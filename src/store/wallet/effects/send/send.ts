import {Effect} from '../../../index';
import {
  CustomTransactionData,
  Key,
  ProposalErrorHandlerProps,
  Recipient,
  TransactionOptions,
  SendMaxInfo,
  TransactionProposal,
  TxDetails,
  Wallet,
  TransactionOptionsContext,
  ProposalErrorHandlerContext,
} from '../../wallet.models';
import {
  FormatAmountStr,
  FromBaseUnits,
  ParseAmount,
  SatToUnit,
  parseAmountToStringIfBN,
} from '../amount/amount';
import {
  FeeLevels,
  GetBitcoinSpeedUpTxFee,
  GetMinFee,
  getFeeRatePerKb,
} from '../fee/fee';
import {
  GetInput,
  GetTransactionHistory,
  TX_HISTORY_LIMIT,
} from '../transactions/transactions';
import {updateWalletTxHistory} from '../../wallet.actions';
import {
  checkEncryptedKeysForEddsaMigration,
  createAtaAndSend,
  formatCryptoAddress,
  formatCurrencyAbbreviation,
  formatFiatAmount,
  getCWCChain,
  getFullLinkedWallet,
  getOrCreateAssociatedTokenAddress,
  getRateByCurrencyName,
  getSolanaATAs,
  getTransactionValue,
  sleep,
  SolanaTokenData,
  toggleTSSModal,
} from '../../../../utils/helper-methods';
import {assertDeviceIntegrityForSensitiveAction} from '../../../../utils/deviceIntegrity';
import {toFiat, checkEncryptPassword} from '../../utils/wallet';
import {startGetRates} from '../rates/rates';
import {GetWalletBalance, startUpdateWalletStatus} from '../status/status';
import {waitForTargetAmountAndUpdateWallet} from '../status/waitForTargetAmountAndUpdateWallet';
import {
  CustomErrorMessage,
  ExcludedUtxosWarning,
  GeneralError,
  WrongPasswordError,
} from '../../../../navigation/wallet/components/ErrorMessages';
import {
  BWCErrorMessage,
  BWCErrorName,
  getErrorName,
} from '../../../../constants/BWCError';
import {Invoice} from '../../../shop/shop.models';
import {
  GetPayProDetails,
  HandlePayPro,
  PayProOptions,
  pushSignaturesWithPayProFallback,
} from '../paypro/paypro';
import {
  checkingBiometricForSending,
  dismissBottomNotificationModal,
  dismissDecryptPasswordModal,
  showBottomNotificationModal,
  showDecryptPasswordModal,
} from '../../../app/app.actions';
import {
  GetPrecision,
  IsERCToken,
  IsVMChain,
  IsSVMChain,
  IsEVMChain,
  IsNonceChain,
} from '../../utils/currency';
import {CommonActions, NavigationProp} from '@react-navigation/native';
import {BwcProvider} from '../../../../lib/bwc';
import {createWalletAddress, ToCashAddress} from '../address/address';
import {WalletRowProps} from '../../../../components/list/WalletRow';
import {t} from 'i18next';
import {
  openUrlWithInAppBrowser,
  submitDeviceEvent,
} from '../../../app/app.effects';
import ReactNativeBiometrics from 'react-native-biometrics';
import {BiometricErrorNotification} from '../../../../constants/BiometricError';
import {DeviceEventEmitter, Platform} from 'react-native';
import {Rates} from '../../../rate/rate.models';
import {
  getCoinAndChainFromCurrencyCode,
  getCurrencyCodeFromCoinAndChain,
} from '../../../../navigation/bitpay-id/utils/bitpay-id-utils';
import {RootStacks, navigationRef} from '../../../../Root';
import {WalletScreens} from '../../../../navigation/wallet/WalletGroup';
import {keyBackupRequired} from '../../../../navigation/tabs/home/components/Crypto';
import {Analytics} from '../../../analytics/analytics.effects';
import {AppActions} from '../../../app';
import {URL} from '../../../../constants';
import {WCV2RequestType} from '../../../wallet-connect-v2/wallet-connect-v2.models';
import {getSignedTransactionFields} from '../../../wallet-connect-v2/wallet-connect-v2.effects';
import {EIP155_SIGNING_METHODS} from '../../../../constants/WalletConnectV2';
import {TabsScreens} from '../../../../navigation/tabs/TabsStack';
import {SupportedTokenOptions} from '../../../../constants/SupportedCurrencyOptions';
import {BitpaySupportedCoins} from '../../../../constants/currencies';
import {getERC20TokenPrice} from '../../../moralis/moralis.effects';
import {logManager} from '../../../../managers/LogManager';
import {ongoingProcessManager} from '../../../../managers/OngoingProcessManager';
import {DeviceEmitterEvents} from '../../../../constants/device-emitter-events';
import {requestDklsWorkerMount} from '../../../../dkls/DklsWorker';
import {ExternalServicesScreens} from '../../../../navigation/services/ExternalServicesGroup';
import {BottomNotificationConfig} from '../../../../components/modal/bottom-notification/BottomNotification';
import {
  requiresTSSSigning,
  TSSSigningCallbacks,
  startTSSSigning,
  pollTxpUntilBroadcast,
} from '../tss-send/tss-send';
import {isHiddenByTestnetMode} from '../../utils/testnet';

const HAS_CONFIRMING_TXS_MAX_AGE_MS = 10 * 1000;
const PAYPRO_GAS_LIMIT_BUFFER_PERCENT = 10;

export const createProposalAndBuildTxDetails =
  (
    tx: TransactionOptions,
  ): Effect<
    Promise<{
      txDetails: TxDetails;
      txp: TransactionProposal;
    }>
  > =>
  async (dispatch, getState) => {
    return new Promise(async (resolve, reject) => {
      try {
        // base tx
        let {
          wallet,
          recipient,
          amount,
          context,
          feeLevel: customFeeLevel,
          feePerKb,
          invoice,
          payProUrl,
          dryRun = true,
          destinationTag,
          payProDetails,
          request,
        } = tx;

        let {credentials, currencyAbbreviation, network, tokenAddress} = wallet;
        const {token, chain} = credentials;
        const formattedAmount = dispatch(
          ParseAmount(amount, currencyAbbreviation, chain, tokenAddress),
        );
        const {
          APP: {defaultAltCurrency},
          WALLET: {
            keys,
            feeLevel: cachedFeeLevel,
            useUnconfirmedFunds,
            queuedTransactions,
          },
        } = getState();

        if (wallet.tssKeyId && credentials.chain === 'bch') {
          tx.signingMethod = 'ecdsa';
        }

        if (
          chain === 'eth' &&
          context !== 'speedupEth' &&
          wallet.transactionHistory?.hasConfirmingTxs
        ) {
          const cachedHistory = wallet.transactionHistory;
          let hasConfirmingTxs = true;
          let verified = true;
          const isFresh =
            !!cachedHistory.hasConfirmingTxsAt &&
            Date.now() - cachedHistory.hasConfirmingTxsAt <
              HAS_CONFIRMING_TXS_MAX_AGE_MS;

          if (!isFresh) {
            const isToken = IsERCToken(currencyAbbreviation, chain);
            try {
              const verificationWallet = isToken
                ? getFullLinkedWallet(keys[wallet.keyId], wallet)
                : wallet;

              if (!verificationWallet) {
                verified = false;
              } else {
                const {CONTACT} = getState();
                const refreshed = await dispatch(
                  GetTransactionHistory({
                    wallet: verificationWallet,
                    transactionsHistory: [],
                    limit: TX_HISTORY_LIMIT,
                    refresh: true,
                    contactList: CONTACT.list,
                  }),
                );

                const recomputedFromFreshPage = !!refreshed.hasConfirmingTxsAt;

                if (recomputedFromFreshPage) {
                  hasConfirmingTxs = !!refreshed.hasConfirmingTxs;
                  if (isToken) {
                    dispatch(
                      updateWalletTxHistory({
                        walletId: wallet.id,
                        keyId: wallet.keyId,
                        transactionHistory: {
                          ...cachedHistory,
                          hasConfirmingTxs,
                          hasConfirmingTxsAt: refreshed.hasConfirmingTxsAt,
                        },
                      }),
                    );
                  }
                } else {
                  verified = false;
                }
              }
            } catch (err) {
              verified = false;
              logManager.warn(
                `Could not re-verify pending ETH txs before send: ${
                  err instanceof Error ? err.message : String(err)
                }`,
              );
            }
          }

          if (!verified) {
            return reject({
              err: new Error(
                t(
                  'Could not check this account for pending transactions. Check your connection and try again.',
                ),
              ),
            });
          }

          if (hasConfirmingTxs) {
            if (!queuedTransactions) {
              return reject({
                err: new Error(
                  t(
                    'There is a pending transaction with a lower account nonce. Wait for your pending transactions to confirm or enable "ETH Queued transactions" in Advanced Settings.',
                  ),
                ),
              });
            } else {
              await dispatch(setEthAddressNonce(wallet, tx));
            }
          }
        }

        if (currencyAbbreviation === 'xrp') {
          tx.destinationTag = destinationTag || recipient.destinationTag;
          if (payProDetails) {
            const instructions = payProDetails.instructions[0];
            const {outputs} = instructions;
            tx.invoiceID = outputs[0].invoiceID;
            tx.destinationTag = outputs[0].destinationTag;
          }

          if (wallet.receiveAddress === recipient.address) {
            return reject({
              err: new Error(
                t(
                  'Cannot send XRP to the same wallet you are trying to send from. Please check the destination address and try it again.',
                ),
              ),
            });
          }
        }

        if (chain === 'sol') {
          if (payProDetails) {
            const instructions = payProDetails.instructions[0];
            const {outputs} = instructions;
            tx.memo = outputs[0].invoiceID;
          }
        }

        const feeLevel =
          customFeeLevel || cachedFeeLevel[chain] || FeeLevels.NORMAL;
        if (!feePerKb && tx.sendMax) {
          feePerKb = await getFeeRatePerKb({
            wallet,
            feeLevel: feeLevel,
          });
        }

        // build transaction proposal options then create full proposal
        const txp = {
          ...(await dispatch(
            buildTransactionProposal({
              ...tx,
              context,
              currency: currencyAbbreviation.toLowerCase(),
              chain,
              tokenAddress: token ? token.address : null,
              toAddress: recipient.address,
              amount: formattedAmount.amountSat,
              network,
              payProUrl,
              feePerKb,
              feeLevel,
              useUnconfirmedFunds,
              request,
            }),
          )),
          dryRun,
        } as Partial<TransactionProposal>;

        wallet.createTxProposal(
          txp,
          async (err: Error, proposal: TransactionProposal) => {
            if (err) {
              return reject({err, tx, txp, getState});
            }
            try {
              const rates = await dispatch(startGetRates({}));
              // building UI object for details
              const txDetails = await dispatch(
                buildTxDetails({
                  proposal,
                  rates,
                  defaultAltCurrencyIsoCode: defaultAltCurrency.isoCode,
                  wallet,
                  recipient,
                  invoice,
                  context,
                  feeLevel,
                  request,
                }),
              );
              txp.id = proposal.id;
              resolve({txDetails, txp: txp as TransactionProposal});
            } catch (err2) {
              reject({err: err2});
            }
          },
          null,
        );
      } catch (err) {
        reject({err});
      }
    });
  };

const setEthAddressNonce =
  (wallet: Wallet, tx: TransactionOptions): Effect<Promise<void>> =>
  async (dispatch, getState) => {
    return new Promise(async resolve => {
      try {
        const {
          coin: currencyAbbreviation,
          chain,
          keyId,
          walletId,
        } = wallet.credentials;

        if (chain !== 'eth' || tx.context === 'speedupEth') {
          return resolve();
        }

        let transactionHistory;
        let nonceWallet: Wallet;
        // linked eth wallet could have pendings txs from different tokens
        // this means we need to check pending txs from the linked wallet if is ERC20Token instead of the sending wallet
        if (IsERCToken(currencyAbbreviation, chain)) {
          const {WALLET} = getState();
          const key = WALLET.keys[keyId];
          const linkedWallet = key.wallets.find(({tokens}) =>
            tokens?.includes(walletId),
          );
          transactionHistory = linkedWallet?.transactionHistory?.transactions;
          nonceWallet = linkedWallet!;
        } else {
          transactionHistory = wallet.transactionHistory?.transactions;
          nonceWallet = wallet;
        }

        let address = nonceWallet?.receiveAddress;

        if (!address) {
          ongoingProcessManager.show('GENERATING_ADDRESS');
          address = await dispatch<Promise<string>>(
            createWalletAddress({wallet: nonceWallet, newAddress: false}),
          );
          ongoingProcessManager.hide();
        }

        const nonce = await getNonce(nonceWallet, chain, address);
        let suggestedNonce: number = nonce;

        const pendingTxsNonce = [];
        if (transactionHistory && transactionHistory[0]) {
          for (let transaction of transactionHistory) {
            if (
              transaction.action === 'sent' ||
              transaction.action === 'moved'
            ) {
              if (transaction.confirmations === 0) {
                pendingTxsNonce.push(transaction.nonce);
              } else {
                break;
              }
            }
          }
        }

        if (pendingTxsNonce && pendingTxsNonce.length > 0) {
          pendingTxsNonce.sort((a, b) => a! - b!);
          for (let i = 0; i < pendingTxsNonce.length; i++) {
            if (pendingTxsNonce[i]! + 1 !== pendingTxsNonce[i + 1]) {
              suggestedNonce = pendingTxsNonce[i]! + 1;
              break;
            }
          }
        }

        logManager.info(
          `Using web3 nonce: ${nonce} - Suggested Nonce: ${suggestedNonce} - pending txs: ${
            suggestedNonce! - nonce
          }`,
        );

        if (tx.nonce == null) {
          tx.nonce = suggestedNonce;
        }

        return resolve();
      } catch (error: any) {
        const errString =
          error instanceof Error ? error.message : JSON.stringify(error);
        logManager.error(`Could not get address nonce ${errString}`);
        return resolve();
      }
    });
  };

export const getNonce = (
  wallet: Wallet,
  chain: string,
  address: string,
): Promise<number> => {
  return new Promise((resolve, reject) => {
    wallet.getNonce(
      {
        coin: chain, // use chain as coin for nonce
        chain,
        network: wallet.network,
        address,
      },
      (err: any, nonce: number) => {
        if (err) {
          return reject(err);
        }
        return resolve(nonce);
      },
    );
  });
};

export const getEstimateGas = (params: {
  wallet: Wallet;
  network: string;
  value: number | string;
  from: string;
  data: string;
  to: string;
  chain: string;
}): Promise<number> => {
  return new Promise((resolve, reject) => {
    params.wallet.getEstimateGas(params, (err: any, nonce: number) => {
      if (err) {
        return reject(err);
      }
      return resolve(nonce);
    });
  });
};

export const getInvoiceEffectiveRate =
  (
    invoice: Invoice,
    coin: string,
    chain: string,
    tokenAddress: string | undefined,
  ): Effect<number | undefined> =>
  dispatch => {
    const precision = dispatch(GetPrecision(coin, chain, tokenAddress));
    const invoiceCurrency = getCurrencyCodeFromCoinAndChain(coin, chain);
    return (
      precision &&
      invoice.price /
        (invoice.paymentSubtotals[invoiceCurrency] / precision.unitToSatoshi)
    );
  };

export const getWalletConnectNativeAmount = (request: WCV2RequestType) =>
  IsSVMChain(request.swapFromChain!)
    ? Number(request.swapAmount) || 0
    : getTransactionValue(request.params.request.params[0]?.value) ?? '0';

/*
 * UI formatted details for confirm view
 * */
export const buildTxDetails =
  ({
    proposal,
    rates,
    defaultAltCurrencyIsoCode,
    wallet,
    recipient,
    invoice,
    context,
    feeLevel = 'custom',
    request,
    feePerKb,
  }: {
    proposal?: TransactionProposal;
    rates: Rates;
    defaultAltCurrencyIsoCode: string;
    wallet: Wallet | WalletRowProps;
    recipient?: Recipient;
    invoice?: Invoice;
    context?: TransactionOptionsContext;
    feeLevel?: string;
    request?: WCV2RequestType;
    feePerKb?: number;
  }): Effect<Promise<TxDetails>> =>
  async dispatch => {
    const signedTransaction =
      context === 'walletConnect' &&
      request?.params.request.method ===
        EIP155_SIGNING_METHODS.ETH_SIGN_TRANSACTION
        ? getSignedTransactionFields(request)
        : undefined;
    return new Promise(async resolve => {
      let gasPrice,
        gasLimit,
        nonce,
        destinationTag,
        coin,
        chain,
        amount,
        fee,
        tokenAddress,
        data,
        memo;

      if (IsERCToken(wallet.currencyAbbreviation, wallet.chain)) {
        tokenAddress =
          wallet.tokenAddress || getTokenAddressForOffchainWallet(wallet);
      }
      if (context === 'walletConnect' && request) {
        const {swapFromChain, swapFromCurrencyAbbreviation} = request;
        const {params} = request?.params?.request;
        gasPrice = params[0]?.gasPrice
          ? parseInt(params[0]?.gasPrice, 16)
          : feePerKb!;
        nonce = params[0]?.nonce && parseInt(params[0]?.nonce, 16);
        data = params[0]?.data;
        chain = swapFromChain;
        coin = swapFromCurrencyAbbreviation;
        amount = getWalletConnectNativeAmount(request);
        if (!IsSVMChain(swapFromChain!) && !proposal) {
          gasLimit =
            (params[0]?.gasLimit && parseInt(params[0]?.gasLimit, 16)) ||
            (params[0]?.gas && parseInt(params[0]?.gas, 16)) ||
            (await getEstimateGas({
              wallet: wallet as Wallet,
              network: wallet.network,
              value: amount,
              from: params[0]?.from,
              to: params[0]?.to,
              data: params[0]?.data,
              chain: swapFromChain!,
            }));
          fee = gasLimit * gasPrice;
        } else if (IsSVMChain(swapFromChain!)) {
          const decodedInstructions = request.decodedInstructions;
          const computUnitLimit =
            decodedInstructions?.setComputeUnitLimit?.[0].computeUnitLimit;
          const computeUnitPrice =
            decodedInstructions?.setComputeUnitPrice?.[0].microLamports;
          const isPriority =
            decodedInstructions?.setComputeUnitPrice?.[0].priority;
          const SOL_BASE_FEE_LAMPORTS = 5000; // default base fee in lamports
          if (computUnitLimit && computeUnitPrice && isPriority) {
            fee =
              SOL_BASE_FEE_LAMPORTS +
              (computUnitLimit * computeUnitPrice) / 1000000; // BWS is setting 5000 lamports as fee anyway
          } else {
            fee = SOL_BASE_FEE_LAMPORTS;
          }
        }
      }
      if (proposal) {
        gasPrice = proposal.gasPrice;
        gasLimit = proposal.gasLimit;
        nonce = proposal.nonce;
        destinationTag = proposal.destinationTag;
        chain = proposal.chain;
        if (context === 'walletConnect' && request && IsEVMChain(chain)) {
          amount = proposal.outputs?.[0]?.amount ?? amount;
        } else {
          coin = proposal.coin;
          amount = proposal.amount;
        }
        fee = proposal.fee || 0;
        memo = proposal.memo;
      }
      if (signedTransaction) {
        const feePerGas =
          signedTransaction.type === 2
            ? signedTransaction.maxFeePerGas!
            : signedTransaction.gasPrice!;
        gasPrice = Number(feePerGas.toString());
        gasLimit = Number(signedTransaction.gasLimit.toString());
        nonce = signedTransaction.nonce;
        fee = signedTransaction.gasLimit.mul(feePerGas).toString();
        amount = signedTransaction.value.toString();
      }

      const selectedTransactionCurrency = getCurrencyCodeFromCoinAndChain(
        wallet.currencyAbbreviation,
        wallet.chain,
      );
      const isOffChain = !proposal;
      if (invoice) {
        amount = isOffChain
          ? invoice.paymentSubtotals[selectedTransactionCurrency]
          : invoice.paymentTotals[selectedTransactionCurrency];
        const coinAndChain = getCoinAndChainFromCurrencyCode(
          selectedTransactionCurrency.toLowerCase(),
        );
        coin = coinAndChain.coin;
        chain = coinAndChain.chain;
        if (isOffChain) {
          fee = 0;
        }
      }
      if (!coin || !chain) {
        throw new Error('Invalid coin or chain');
      }
      let attachedNativeAmount: string | undefined;
      if (
        context === 'walletConnect' &&
        request &&
        !IsSVMChain(chain) &&
        IsERCToken(coin, chain)
      ) {
        tokenAddress = request.senderContractAddress ?? tokenAddress;
        attachedNativeAmount = Number(amount)
          ? parseAmountToStringIfBN(amount)
          : undefined;
        amount = request.swapAmount || 0;
      }

      const amountSat = amount!;
      amount = Number(amount); // Support BN (use number instead string only for view)
      let effectiveRate;
      if (invoice && defaultAltCurrencyIsoCode === invoice.currency) {
        effectiveRate = dispatch(
          getInvoiceEffectiveRate(
            invoice,
            selectedTransactionCurrency,
            chain,
            tokenAddress,
          ),
        );
      }
      const opts = {
        effectiveRate,
        defaultAltCurrencyIsoCode,
        rates,
        coin,
        chain,
      };
      const rateStr = await dispatch(getRateStr(opts));
      const networkCost =
        !isOffChain &&
        selectedTransactionCurrency &&
        invoice?.minerFees[selectedTransactionCurrency]?.totalFee;
      const isERC20 = IsERCToken(coin, chain);
      const effectiveRateForFee = isERC20 ? undefined : effectiveRate; // always use chain rates for fee values

      const {type, name, address, email} = recipient || {};
      const feeToFiat = dispatch(
        toFiat(
          fee,
          defaultAltCurrencyIsoCode,
          BitpaySupportedCoins[chain]?.feeCurrency,
          chain,
          rates,
          undefined,
          effectiveRateForFee,
        ),
      );
      const amountToFiat = dispatch(
        toFiat(
          amount,
          defaultAltCurrencyIsoCode,
          coin,
          chain,
          rates,
          tokenAddress,
          effectiveRate,
        ),
      );
      const attachedNativeToFiat = attachedNativeAmount
        ? dispatch(
            toFiat(
              Number(attachedNativeAmount),
              defaultAltCurrencyIsoCode,
              BitpaySupportedCoins[chain]?.feeCurrency,
              chain,
              rates,
              undefined,
              effectiveRateForFee,
            ),
          )
        : 0;
      const subTotalToFiat = amountToFiat + attachedNativeToFiat;
      const percentageOfTotalAmount =
        (feeToFiat / (subTotalToFiat + feeToFiat)) * 100;
      const amountStr = dispatch(
        // @ts-ignore
        FormatAmountStr(coin, chain, tokenAddress, amountSat, true),
      );
      const formatNativeAmount = (nativeAmount: number | string) =>
        dispatch(
          FormatAmountStr(
            BitpaySupportedCoins[chain]?.feeCurrency,
            chain,
            undefined,
            nativeAmount,
            true,
          ),
        );
      const tx = {
        context,
        currency: coin,
        sendingTo: {
          recipientType: type,
          recipientName: name,
          recipientEmail: email,
          recipientAddress: address && formatCryptoAddress(address),
          img: wallet.img,
          recipientFullAddress: address,
          recipientChain: chain,
          recipientCoin: coin,
          badgeImg: wallet.badgeImg,
        },
        ...(Number(fee) !== 0 && {
          fee: {
            feeLevel,
            cryptoAmount: dispatch(
              FormatAmountStr(
                BitpaySupportedCoins[chain]?.feeCurrency,
                chain,
                undefined,
                fee,
                true,
              ),
            ),
            fiatAmount: formatFiatAmount(feeToFiat, defaultAltCurrencyIsoCode),
            percentageOfTotalAmountStr: `${percentageOfTotalAmount.toFixed(
              2,
            )}%`,
            percentageOfTotalAmount,
          },
        }),
        ...(networkCost && {
          networkCost: {
            cryptoAmount: dispatch(
              // @ts-ignore
              FormatAmountStr(
                BitpaySupportedCoins[chain]?.feeCurrency,
                chain,
                undefined,
                networkCost,
                true,
              ),
            ),
            fiatAmount: formatFiatAmount(
              dispatch(
                toFiat(
                  networkCost,
                  defaultAltCurrencyIsoCode,
                  BitpaySupportedCoins[chain]?.feeCurrency,
                  chain,
                  rates,
                  undefined,
                  effectiveRateForFee,
                ),
              ),
              defaultAltCurrencyIsoCode,
            ),
          },
        }),
        sendingFrom: {
          walletName: wallet.walletName || wallet.credentials.walletName,
          img: wallet.img,
          badgeImg: wallet.badgeImg,
        },
        subTotal: {
          cryptoAmount: attachedNativeAmount
            ? `${amountStr}\n + ${formatNativeAmount(attachedNativeAmount)}`
            : amountStr,
          fiatAmount: formatFiatAmount(
            subTotalToFiat,
            defaultAltCurrencyIsoCode,
          ),
        },
        total: {
          cryptoAmount: isERC20
            ? `${amountStr}\n + ${formatNativeAmount(
                attachedNativeAmount
                  ? (
                      BigInt(attachedNativeAmount) +
                      BigInt(parseAmountToStringIfBN(fee))
                    ).toString()
                  : fee,
              )}`
            : dispatch(
                FormatAmountStr(
                  coin,
                  chain,
                  tokenAddress,
                  (
                    BigInt(parseAmountToStringIfBN(amountSat)) +
                    BigInt(parseAmountToStringIfBN(fee))
                  ).toString(),
                  true,
                ),
              ),
          fiatAmount: formatFiatAmount(
            subTotalToFiat + feeToFiat,
            defaultAltCurrencyIsoCode,
          ),
        },
        gasPrice: gasPrice ? Number((gasPrice * 1e-9).toFixed(2)) : undefined,
        gasLimit,
        nonce,
        destinationTag,
        memo,
        rateStr,
        data,
      };
      return resolve(tx);
    });
  };

const getRateStr =
  (opts: {
    effectiveRate: number | undefined;
    rates: Rates;
    defaultAltCurrencyIsoCode: string;
    coin: string;
    chain: string;
    contractAddress?: string;
  }): Effect<Promise<string | undefined>> =>
  async (dispatch): Promise<string | undefined> => {
    let fiatRate = opts.effectiveRate;

    if (!fiatRate) {
      const rate = getRateByCurrencyName(
        opts.rates,
        opts.coin.toLowerCase(),
        opts.chain,
        opts.contractAddress,
      );

      if (rate) {
        fiatRate = rate.find(
          r => r.code === opts.defaultAltCurrencyIsoCode,
        )?.rate;
      }

      if (!fiatRate && opts.contractAddress) {
        const senderTokenPrice = (
          await dispatch(
            getERC20TokenPrice({
              address: opts.contractAddress,
              chain: opts.chain,
            }),
          )
        ).usdPrice;
        fiatRate = senderTokenPrice;
      }
    }

    if (!fiatRate) {
      return Promise.resolve(undefined);
    }

    return Promise.resolve(
      `1 ${formatCurrencyAbbreviation(opts.coin)} @ ${formatFiatAmount(
        parseFloat(fiatRate.toFixed(2)),
        opts.defaultAltCurrencyIsoCode,
      )}`,
    );
  };

/*
 * txp options object for wallet.createTxProposal
 * */
export const buildTransactionProposal =
  (tx: Partial<TransactionOptions>): Effect<Promise<object>> =>
  dispatch => {
    return new Promise(async (resolve, reject) => {
      try {
        const {
          currency,
          chain,
          feeLevel,
          feePerKb,
          invoiceID,
          message,
          payProUrl,
          sendMax,
          wallet,
          inputs,
          recipientList,
          request,
          context,
          solanaPayOpts,
        } = tx;
        let {customData} = tx;

        if (!customData) {
          if (tx.recipient?.type === 'wallet') {
            customData = {
              toWalletName: tx.recipient.name || null,
            };
          } else if (tx.recipient?.email) {
            customData = {
              recipientEmail: tx.recipient.email,
            };
          } else if (context === 'walletConnect') {
            customData = {
              service: 'walletConnect',
            };
          }
        }

        if (!chain) {
          throw new Error('Chain is required');
        }

        const isWalletConnectEvm =
          context === 'walletConnect' && IsEVMChain(chain);
        const txp: Partial<TransactionProposal> = {
          coin: currency?.toLowerCase(),
          chain,
          customData,
          feePerKb,
          ...(!feePerKb && {feeLevel}),
          invoiceID,
          message,
        };
        // currency specific
        switch (chain) {
          case 'eth':
          case 'matic':
            txp.from = tx.from;
            txp.nonce = tx.nonce;
            txp.gasLimit = tx.gasLimit;
            txp.tokenAddress = isWalletConnectEvm ? undefined : tx.tokenAddress;
            txp.multisigContractAddress = tx.multisigContractAddress;
            break;
          case 'xrp':
            txp.destinationTag = tx.destinationTag;
            break;
          case 'bch':
            tx.toAddress = !recipientList
              ? ToCashAddress(tx.toAddress!, false)
              : undefined;
          case 'sol':
            txp.memo = tx.memo;
            break;
        }

        // unconfirmed funds
        txp.excludeUnconfirmedUtxos = !tx.useUnconfirmedFunds;

        // bch related
        if (tx.signingMethod) {
          txp.signingMethod = 'ecdsa';
        }

        const verifyExcludedUtxos = (
          sendMaxInfo: SendMaxInfo,
          currencyAbbreviation: string,
          tokenAddress: string | undefined,
          _chain: string,
        ) => {
          const warningMsg = [];
          if (sendMaxInfo.utxosBelowFee > 0) {
            const amountBelowFeeStr =
              sendMaxInfo.amountBelowFee /
              dispatch(
                GetPrecision(currencyAbbreviation, _chain, tokenAddress),
              )!.unitToSatoshi!;
            const message_a = t(
              'A total of were excluded. These funds come from UTXOs smaller than the network fee provided',
              {
                amountBelowFeeStr,
                currencyAbbreviation: currencyAbbreviation.toUpperCase(),
              },
            );
            warningMsg.push(message_a);
          }

          if (sendMaxInfo.utxosAboveMaxSize > 0) {
            const amountAboveMaxSizeStr =
              sendMaxInfo.amountAboveMaxSize /
              dispatch(
                GetPrecision(currencyAbbreviation, _chain, tokenAddress),
              )!.unitToSatoshi;
            const message_b = t(
              'A total of were excluded. The maximum size allowed for a transaction was exceeded.',
              {
                amountAboveMaxSizeStr,
                currencyAbbreviation: currencyAbbreviation.toUpperCase(),
              },
            );
            warningMsg.push(message_b);
          }
          return warningMsg.join('\n');
        };

        // send max
        if (sendMax && wallet) {
          if (IsERCToken(wallet.currencyAbbreviation, wallet.chain)) {
            txp.amount = tx.amount = wallet.balance.satAvailable;
          } else {
            const sendMaxInfo = await getSendMaxInfo({
              wallet,
              opts: {
                feePerKb,
                excludeUnconfirmedUtxos: txp.excludeUnconfirmedUtxos,
                returnInputs: true,
              },
            });
            const {amount, inputs: _inputs, fee} = sendMaxInfo;

            txp.amount = tx.amount = amount;
            txp.inputs = _inputs;
            // Either fee or feePerKb can be available
            txp.fee = fee;
            txp.feePerKb = undefined;

            const warningMsg = verifyExcludedUtxos(
              sendMaxInfo,
              wallet.currencyAbbreviation,
              wallet.tokenAddress,
              wallet.chain,
            );

            if (warningMsg) {
              dispatch(
                showBottomNotificationModal(
                  ExcludedUtxosWarning({
                    errMsg: warningMsg,
                  }),
                ),
              );
            }
          }
        }

        // outputs
        txp.outputs = [];
        switch (context) {
          case 'multisend':
            if (recipientList) {
              recipientList.forEach(r => {
                const formattedAmount = dispatch(
                  ParseAmount(r.amount || 0, chain, chain, undefined),
                );
                txp.outputs?.push({
                  toAddress:
                    chain === 'bch'
                      ? ToCashAddress(r.address!, false)
                      : r.address,
                  amount: formattedAmount.amountSat,
                  message: tx.description,
                  data: tx.data,
                });
              });
            }
            break;
          case 'paypro':
            txp.payProUrl = payProUrl;
            if (IsEVMChain(chain)) {
              txp.gasLimitBuffer = PAYPRO_GAS_LIMIT_BUFFER_PERCENT;
            }
            const {instructions} = tx.payProDetails;
            for (const instruction of instructions) {
              txp.outputs.push({
                toAddress: instruction.toAddress,
                amount: instruction.amount,
                message: instruction.message,
                data: instruction.data,
                gasLimit: tx.gasLimit,
              });
            }
            break;
          case 'selectInputs':
            // new amount and fee calculation
            const {currencyAbbreviation, tokenAddress} = wallet as Wallet;
            const totalAmount = inputs!.reduce(
              (total, utxo) => total + Number(utxo.amount),
              0,
            );
            const precision = dispatch(
              GetPrecision(currencyAbbreviation, chain, tokenAddress),
            )!.unitDecimals;
            const formattedTotalAmount = Number(totalAmount).toFixed(precision);
            const estimatedFee = await GetMinFee(
              wallet!,
              1,
              inputs?.length,
              feeLevel,
            );
            const formattedEstimatedFee = dispatch(
              SatToUnit(
                estimatedFee,
                currencyAbbreviation,
                chain,
                tokenAddress,
              ),
            );
            const amount =
              Number(formattedTotalAmount) - formattedEstimatedFee!;
            const formattedAmount = dispatch(
              ParseAmount(amount, currencyAbbreviation, chain, tokenAddress),
            );

            txp.inputs = inputs;
            txp.amount = tx.amount = formattedAmount.amountSat;
            txp.fee = estimatedFee;
            txp.feeLevel = undefined;
            if (tx.replaceTxByFee) {
              txp.replaceTxByFee = true;
            }
            txp.outputs.push({
              toAddress: tx.toAddress,
              amount: tx.amount,
              message: tx.description,
              data: tx.data,
            });
            break;
          case 'fromReplaceByFee':
            txp.inputs = tx.inputs;
            txp.replaceTxByFee = true;
            if (recipientList) {
              recipientList.forEach(r => {
                const formattedAmount_rbf = dispatch(
                  ParseAmount(r.amount || 0, chain, chain, undefined),
                );
                txp.outputs?.push({
                  toAddress: r.address,
                  amount: formattedAmount_rbf.amountSat,
                  message: tx.description,
                });
              });
            } else {
              txp.outputs.push({
                toAddress: tx.toAddress,
                amount: tx.amount!,
                message: tx.description,
                data: tx.data,
              });
            }
            break;
          case 'speedupBtcReceive':
            txp.inputs = tx.inputs;
            txp.excludeUnconfirmedUtxos = true;
            txp.fee = tx.fee;
            txp.feeLevel = undefined;

            txp.outputs.push({
              toAddress: tx.toAddress,
              amount: tx.amount!,
              message: tx.description,
              data: tx.data,
            });
            break;
          case 'walletConnect':
            if (request) {
              const {swapFromChain, swapFromCurrencyAbbreviation} = request;
              const {params} = request?.params?.request;
              const gasPrice = params[0]?.gasPrice
                ? parseInt(params[0]?.gasPrice, 16)
                : feePerKb!;
              txp.nonce = params[0]?.nonce && parseInt(params[0]?.nonce, 16);
              txp.chain = swapFromChain;
              txp.amount = getWalletConnectNativeAmount(request);
              let gasLimit;
              if (!IsSVMChain(swapFromChain!)) {
                txp.coin = BitpaySupportedCoins[swapFromChain!].coin;
                if (
                  request.transactionDataName === 'PAY' &&
                  request.senderContractAddress &&
                  request.swapAmount &&
                  swapFromCurrencyAbbreviation !== txp.coin
                ) {
                  const {availableAmount} = await GetWalletBalance(wallet!, {
                    tokenAddress: request.senderContractAddress,
                  });
                  if (
                    BigInt(parseAmountToStringIfBN(availableAmount)) <
                    BigInt(request.swapAmount)
                  ) {
                    throw new Error(t('Insufficient funds'));
                  }
                }
                gasLimit =
                  (params[0]?.gasLimit && parseInt(params[0]?.gasLimit, 16)) ||
                  (params[0]?.gas && parseInt(params[0]?.gas, 16)) ||
                  (await getEstimateGas({
                    wallet: wallet as Wallet,
                    network: (wallet as Wallet).network,
                    value: txp.amount,
                    from: params[0]?.from,
                    to: params[0]?.to,
                    data: params[0]?.data,
                    chain: swapFromChain!,
                  }));
                txp.fee = gasLimit * gasPrice || undefined;
              } else {
                txp.coin = swapFromCurrencyAbbreviation;
                const decodedInstructions = request.decodedInstructions;
                const computUnitLimit =
                  decodedInstructions?.setComputeUnitLimit?.[0]
                    .computeUnitLimit;
                const computeUnitPrice =
                  decodedInstructions?.setComputeUnitPrice?.[0].microLamports;
                const isPriority =
                  decodedInstructions?.setComputeUnitPrice?.[0].priority;
                const SOL_BASE_FEE_LAMPORTS = 5000; // default base fee in lamports
                if (computUnitLimit && computeUnitPrice && isPriority) {
                  txp.fee =
                    SOL_BASE_FEE_LAMPORTS +
                    (computUnitLimit * computeUnitPrice) / 1000000; // BWS is setting 5000 lamports as fee anyway
                } else {
                  txp.fee = SOL_BASE_FEE_LAMPORTS;
                }
              }
              txp.feeLevel = undefined;
              txp.outputs.push({
                toAddress: tx.toAddress,
                amount: txp.amount,
                message: tx.description,
                data: params[0]?.data,
                gasLimit,
              });
            }
            break;
          default:
            let ataAddress: string | undefined;
            if (IsSVMChain(chain) && tx.tokenAddress) {
              const toSolanaTokens = await getSolanaATAs(
                tx.toAddress!,
                wallet?.network,
              );

              ataAddress = toSolanaTokens.find(
                (item: {mintAddress: string}) =>
                  item.mintAddress === tx.tokenAddress,
              )?.ataAddress;

              if (!ataAddress) {
                ataAddress = await getOrCreateAssociatedTokenAddress({
                  mint: tx.tokenAddress!,
                  feePayer: tx.toAddress!,
                });
                txp.ataOwnerAddress = tx.toAddress;
                logManager.debug(
                  `Using ATA Address from getOrCreateAssociatedTokenAddress: ${ataAddress}`,
                );
              }
            }

            const toAddress =
              IsSVMChain(txp.chain!) && tx.tokenAddress
                ? ataAddress
                : tx.toAddress!;

            txp.outputs.push({
              toAddress: toAddress,
              amount: tx.amount!,
              message: tx.description,
              data: tx.data,
              gasLimit: tx.gasLimit,
            });
        }

        if (tx.tokenAddress && !isWalletConnectEvm) {
          txp.tokenAddress = tx.tokenAddress;
          if (tx.context !== 'paypro') {
            if (IsEVMChain(txp.chain!)) {
              for (const output of txp.outputs) {
                if (output.amount) {
                  output.amount = parseAmountToStringIfBN(output.amount);
                }
                if (!output.data) {
                  output.data = BwcProvider.getInstance()
                    .getCore()
                    .Transactions.get({chain: getCWCChain(txp.chain!)})
                    .encodeData({
                      recipients: [
                        {address: output.toAddress, amount: output.amount},
                      ],
                      tokenAddress: tx.tokenAddress,
                    });
                }
              }
            } else {
              const fromSolanaTokens: SolanaTokenData[] = await getSolanaATAs(
                wallet?.receiveAddress!,
                wallet?.network,
              );
              const fromAta = fromSolanaTokens.find((item: SolanaTokenData) => {
                return item.mintAddress === tx.tokenAddress;
              });

              if (fromAta) {
                txp.fromAta = fromAta?.ataAddress;
                txp.decimals = fromAta?.decimals;
              } else {
                const ataAddress = await getOrCreateAssociatedTokenAddress({
                  mint: tx.tokenAddress!,
                  feePayer: wallet?.receiveAddress!,
                });
                txp.fromAta = ataAddress;
                logManager.debug(
                  `Using ATA Address from getOrCreateAssociatedTokenAddress: ${ataAddress}`,
                );
              }

              if (solanaPayOpts?.memo) {
                txp.memo = solanaPayOpts.memo;
              }
            }
          }
        }

        // A Solana Pay memo says what the payment is for (BitPay matches SOL
        // invoice payments by it), so native SOL sends need it as much as SPL.
        if (solanaPayOpts?.memo && IsSVMChain(txp.chain!) && !txp.memo) {
          txp.memo = solanaPayOpts.memo;
        }

        resolve(txp);
      } catch (error) {
        reject(error);
      }
    });
  };

// BWC defaults BCH proposals to schnorr, but TSS produces ECDSA signatures.
const withTssBchSigningMethod = <T extends Partial<TransactionProposal>>(
  wallet: Wallet,
  txp: T,
): T =>
  wallet.tssKeyId && wallet.credentials.chain === 'bch'
    ? {...txp, signingMethod: 'ecdsa'}
    : txp;

// Keys imported from a Ledger in older versions still load and show
// balances, but the app can no longer sign for them.
export const HARDWARE_WALLET_SIGNING_UNSUPPORTED =
  'Sending from a hardware wallet is no longer supported in the BitPay app. Use the wallet’s own app to send.';

export const startSendPayment =
  ({
    txp,
    key,
    wallet,
    recipient,
    tssCallbacks,
    setShowTSSProgressModal,
  }: {
    txp: Partial<TransactionProposal>;
    key: Key;
    wallet: Wallet;
    recipient?: Recipient;
    tssCallbacks?: TSSSigningCallbacks;
    setShowTSSProgressModal?: (show: boolean) => void;
  }): Effect<Promise<any>> =>
  async dispatch => {
    return new Promise(async (resolve, reject) => {
      if (key.hardwareSource) {
        return reject(new Error(HARDWARE_WALLET_SIGNING_UNSUPPORTED));
      }
      try {
        wallet.createTxProposal(
          withTssBchSigningMethod(wallet, {...txp, dryRun: false}),
          async (err: Error, proposal: TransactionProposal) => {
            if (err) {
              return reject(err);
            }

            try {
              const broadcastedTx = await dispatch(
                publishAndSign({
                  txp: proposal,
                  key,
                  wallet,
                  recipient,
                  ataOwnerAddress: txp.ataOwnerAddress,
                  tssCallbacks,
                  setShowTSSProgressModal,
                }),
              );
              return resolve(broadcastedTx);
            } catch (e) {
              return reject(e);
            }
          },
          null,
        );
      } catch (err) {
        const errString =
          err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(`startSendPayment: ${errString}`);
        reject(err);
      }
    });
  };

export const publishAndSign =
  ({
    txp,
    key,
    wallet,
    recipient,
    password,
    signingMultipleProposals,
    ataOwnerAddress,
    tssCallbacks,
    setShowTSSProgressModal,
  }: {
    txp: TransactionProposal;
    key: Key;
    wallet: Wallet;
    recipient?: Recipient;
    password?: string;
    signingMultipleProposals?: boolean; // when signing multiple proposals from a wallet we ask for decrypt password and biometric before
    ataOwnerAddress?: string; // only for solana tokens, if the recipient needs to create an associated token account
    tssCallbacks?: TSSSigningCallbacks;
    setShowTSSProgressModal?: (show: boolean) => void;
  }): Effect<Promise<Partial<TransactionProposal> | void>> =>
  async (dispatch, getState) => {
    return new Promise(async (resolve, reject) => {
      try {
        assertDeviceIntegrityForSensitiveAction('crypto-sign');
      } catch (error) {
        return reject(error);
      }

      if (key.hardwareSource) {
        return reject(new Error(HARDWARE_WALLET_SIGNING_UNSUPPORTED));
      }

      const {APP} = getState();

      if (APP.biometricLockActive && !signingMultipleProposals) {
        try {
          if (setShowTSSProgressModal) {
            await toggleTSSModal(setShowTSSProgressModal, false);
          }
          await dispatch(checkBiometricForSending());
          if (setShowTSSProgressModal) {
            await toggleTSSModal(setShowTSSProgressModal, true);
          }
        } catch (error) {
          return reject(error);
        }
      }

      if (key.isPrivKeyEncrypted && !signingMultipleProposals) {
        if (setShowTSSProgressModal) {
          await toggleTSSModal(setShowTSSProgressModal, false);
        }
        try {
          password = await new Promise<string>(async (_resolve, _reject) => {
            await sleep(500);
            dispatch(
              showDecryptPasswordModal({
                onSubmitHandler: async (_password: string) => {
                  dispatch(dismissDecryptPasswordModal());
                  await sleep(500);
                  if (checkEncryptPassword(key, _password)) {
                    dispatch(
                      checkEncryptedKeysForEddsaMigration(key, _password),
                    );
                    _resolve(_password);
                  } else {
                    _reject('invalid password');
                  }
                },
                onCancelHandler: () => {
                  _reject('password canceled');
                },
              }),
            );
          });
        } catch (error) {
          return reject(error);
        }
        if (setShowTSSProgressModal) {
          await toggleTSSModal(setShowTSSProgressModal, true);
        }
      }

      const isTSSSigning = requiresTSSSigning(wallet, key);
      if (isTSSSigning) {
        requestDklsWorkerMount();
      }
      try {
        if (isTSSSigning && !tssCallbacks) {
          tssCallbacks = {
            onStatusChange: status =>
              logManager.debug(`[TSS] Status: ${status}`),
            onProgressUpdate: progress =>
              logManager.debug(`[TSS] Progress: ${JSON.stringify(progress)}`),
            onCopayerStatusChange: (id, status) =>
              logManager.debug(`[TSS] Copayer ${id}: ${status}`),
            onRoundUpdate: (round, type) =>
              logManager.debug(`[TSS] Round ${round} ${type}`),
            onError: err => logManager.error(`[TSS] Error: ${err.message}`),
            onComplete: () => logManager.debug(`[TSS] Complete`),
          };
        }
        if (ataOwnerAddress && txp.tokenAddress && IsSVMChain(txp.chain)) {
          const xPrivKeyEDDSA = password
            ? key.methods!.get(password, 'EDDSA').xPrivKey
            : key.properties!.xPrivKeyEDDSA;
          const opts = {
            ataAddress: txp.outputs[0].toAddress!,
            ownerAddress: ataOwnerAddress,
            mintAddress: txp.tokenAddress,
            derivation: {
              xPrivKeyEDDSA,
              rootPath: wallet.credentials.rootPath,
              network: wallet.network,
            },
            network: txp.network,
          };
          logManager.debug(
            `creating ATA if needed for: ${ataOwnerAddress} - mint: ${txp.tokenAddress}`,
          );
          const result = await createAtaAndSend(opts);
          logManager.debug(
            `success create ata [publishAndSign]: ${JSON.stringify(result)}`,
          );
          await sleep(3000);
        }

        let publishedTx: TransactionProposal | undefined;
        let broadcastedTx: Partial<TransactionProposal> | null = null;

        // Publish if needed
        if (txp.status !== 'pending' || txp.refreshOnPublish) {
          publishedTx = (await publishTx(wallet, txp)) as TransactionProposal;
          logManager.debug('success publish [publishAndSign]');
        }

        let txpToSign = publishedTx || txp;

        // Nonce-based chains (EVM, XRP) without a nonce need one assigned before signing.
        // TODO: remove deferNonce check once BWS always defers nonce for nonce chains
        if (
          (txpToSign.deferNonce || txpToSign.nonce == null) &&
          IsNonceChain(txpToSign.chain)
        ) {
          txpToSign = (await wallet.prepareTx({
            txp: txpToSign,
          })) as TransactionProposal;
          logManager.info(
            `prepareTx: BWS assigned nonce ${txpToSign.nonce} to txp ${txpToSign.id}`,
          );
        }

        if (key.isReadOnly) {
          // read only wallet
          return resolve(publishedTx);
        }

        let signedTx: TransactionProposal | null = null;

        if (isTSSSigning) {
          signedTx = await dispatch(
            startTSSSigning({
              key,
              wallet,
              txp: txpToSign as TransactionProposal,
              callbacks: tssCallbacks!,
              password,
            }),
          );
          logManager.debug('success TSS sign [publishAndSign]');
        } else {
          signedTx = (await signTx(
            wallet,
            key,
            txpToSign,
            password,
          )) as TransactionProposal;
          logManager.debug('success sign [publishAndSign]');
        }

        if (signedTx.status === 'accepted') {
          if (isTSSSigning) {
            tssCallbacks?.onStatusChange('broadcasting');
            try {
              broadcastedTx = await broadcastTx(wallet, signedTx);
            } catch (broadcastError) {
              // Another copayer may have already broadcasted — poll for confirmed state.
              broadcastedTx = await pollTxpUntilBroadcast(
                wallet,
                signedTx.id,
                broadcastError,
              );
            }
            tssCallbacks?.onStatusChange('complete');
          } else {
            broadcastedTx = await broadcastTx(wallet, signedTx);
          }
          logManager.debug('success broadcast [publishAndSign]');

          const {fee, amount} = broadcastedTx as {
            fee: number | string;
            amount: number | string;
          };
          const targetAmount =
            wallet.balance.sat - (Number(fee) + Number(amount));

          setTimeout(() => {
            // show refresing in wallet details view
            DeviceEventEmitter.emit(DeviceEmitterEvents.SET_REFRESHING, true);
            dispatch(
              waitForTargetAmountAndUpdateWallet({
                key,
                wallet,
                targetAmount,
                recipient,
              }),
            );
          }, 3000);
        } else {
          if (isTSSSigning && signedTx.status === 'broadcasted') {
            tssCallbacks?.onStatusChange('complete');
          }
          dispatch(startUpdateWalletStatus({key, wallet, force: true}));
        }

        let resultTx = broadcastedTx ? broadcastedTx : signedTx;
        logManager.info(`resultTx [publishAndSign]: ${resultTx?.txid}`);

        // SumSub Device Intelligence: track BitPay invoice payments only (not plain sends).
        if (broadcastedTx && txp.payProUrl) {
          // SumSub expects the decimal coin amount, not base units.
          const sentSat = (broadcastedTx as {amount?: number}).amount;
          const decimalAmount =
            sentSat != null
              ? dispatch(
                  SatToUnit(
                    sentSat,
                    wallet.currencyAbbreviation,
                    wallet.chain,
                    wallet.tokenAddress,
                  ),
                )
              : undefined;
          const invoiceId = String(txp.payProUrl)
            .split('/i/')[1]
            ?.split('?')[0];
          dispatch(
            submitDeviceEvent({
              event: 'payment-posted',
              currencyCode: wallet.currencyAbbreviation?.toUpperCase(),
              amount: decimalAmount,
              invoiceId,
              paymentTxnId: resultTx?.txid,
            }),
          );
        }

        if (APP.notificationsAccepted && wallet.chain === 'btc') {
          wallet.txConfirmationSubscribe(
            {txid: resultTx?.id, amount: txp.amount},
            (err: any) => {
              if (err) {
                logManager.error(
                  '[publishAndSign] txConfirmationSubscribe err',
                  err,
                );
              }
            },
          );
        }

        resolve(resultTx);
      } catch (err) {
        const errorStr =
          err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(`[publishAndSign] err: ${errorStr}`);
        // workaround for 500 - Transaction simulation failed SOL err from bws
        if (
          errorStr.includes('Transaction simulation failed') &&
          IsSVMChain(txp.chain)
        ) {
          return reject(
            new Error(
              'Your Solana wallet may not have enough SOL to cover network fees and rent-exempt balance. Please add some SOL to your wallet first, then try again.',
            ),
          );
        }

        if (isTSSSigning && tssCallbacks) {
          tssCallbacks.onStatusChange('error');
          tssCallbacks.onError(
            err instanceof Error ? err : new Error(errorStr),
          );
        }

        // if broadcast fails, remove transaction proposal
        try {
          // except for multisig pending transactions (unless TSS, which should always be removed on error)
          if (txp.status !== 'pending' || isTSSSigning) {
            await removeTxp(wallet, txp);
          }
        } catch (removeTxpErr: any) {
          logManager.error(
            `[publishAndSign] err - Could not delete payment proposal: ${removeTxpErr?.message}`,
          );
        }
        reject(err);
      }
    });
  };

export const publishAndSignMultipleProposals =
  ({
    txps,
    key,
    wallet,
    recipient,
  }: {
    txps: TransactionProposal[];
    key: Key;
    wallet: Wallet;
    recipient?: Recipient;
  }): Effect<Promise<(Partial<TransactionProposal> | void)[]>> =>
  async (dispatch, getState) => {
    return new Promise(async (resolve, reject) => {
      try {
        assertDeviceIntegrityForSensitiveAction('crypto-sign');

        const signingMultipleProposals = true;
        let password: string | undefined;
        const {
          APP: {biometricLockActive},
        } = getState();

        if (biometricLockActive) {
          try {
            await dispatch(checkBiometricForSending());
          } catch (error) {
            return reject(error);
          }
        }
        if (key.isPrivKeyEncrypted) {
          try {
            password = await new Promise<string>(async (_resolve, _reject) => {
              ongoingProcessManager.hide(); // dismiss any previous modal
              await sleep(500);
              dispatch(
                showDecryptPasswordModal({
                  onSubmitHandler: async (_password: string) => {
                    dispatch(dismissDecryptPasswordModal());
                    await sleep(500);
                    if (checkEncryptPassword(key, _password)) {
                      dispatch(
                        checkEncryptedKeysForEddsaMigration(key, _password),
                      );
                      _resolve(_password);
                    } else {
                      _reject('invalid password');
                    }
                  },
                  onCancelHandler: () => {
                    _reject('password canceled');
                  },
                }),
              );
            });
          } catch (error) {
            return reject(error);
          }
        }
        // Process transactions with a nonce sequentially
        const resultsWithNonce: (
          | Partial<TransactionProposal>
          | void
          | Error
        )[] = [];
        const nonceTxs = txps.filter(txp => {
          const hasAssignedNonce = txp.nonce !== undefined; // BWS already set a nonce (normal flow)
          const hasDeferredNonce = txp.deferNonce; // flagged txp — app assigns nonce via prepareTx
          const isMissingNonceOnNonceChain =
            txp.nonce == null && IsNonceChain(txp.chain); // handles when BWS always defers nonce by default (deferNonce flag won't be needed)
          return (
            hasAssignedNonce || hasDeferredNonce || isMissingNonceOnNonceChain
          );
        });
        nonceTxs.sort((a, b) => (a.nonce || 0) - (b.nonce || 0));
        for (const txp of nonceTxs) {
          try {
            const result = await dispatch(
              publishAndSign({
                txp,
                key,
                wallet,
                recipient,
                password,
                signingMultipleProposals,
              }),
            );
            resultsWithNonce.push(result);
          } catch (err) {
            const errorStr =
              err instanceof Error ? err.message : JSON.stringify(err);
            logManager.error(`Error signing transaction proposal: ${errorStr}`);
            resultsWithNonce.push(err);
          }
        }

        // Process transactions without a nonce concurrently
        const withoutNonce = txps.filter(
          txp =>
            txp.nonce === undefined &&
            !txp.deferNonce &&
            !IsNonceChain(txp.chain),
        );
        const promisesWithoutNonce: Promise<
          Partial<TransactionProposal> | void | Error
        >[] = withoutNonce.map(txp =>
          dispatch(
            publishAndSign({
              txp,
              key,
              wallet,
              recipient,
              password,
              signingMultipleProposals,
            }),
          ).catch(err => {
            const errorStr =
              err instanceof Error ? err.message : JSON.stringify(err);
            logManager.error(`Error signing transaction proposal: ${errorStr}`);
            return err;
          }),
        );
        const resultsWithoutNonce = await Promise.all(promisesWithoutNonce);
        return resolve([...resultsWithNonce, ...resultsWithoutNonce]);
      } catch (err) {
        const errorStr =
          err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(`Error signing transaction proposal: ${errorStr}`);
        return reject(err);
      }
    });
  };

export const createTxProposal =
  (
    wallet: Wallet,
    txp: Partial<TransactionProposal>,
  ): Effect<Promise<TransactionProposal>> =>
  (dispatch, getState) => {
    return new Promise((resolve, reject) => {
      wallet.createTxProposal(
        withTssBchSigningMethod(wallet, txp),
        (err: Error, createdTxp: TransactionProposal) => {
          if (err) {
            return reject({
              err,
              tx: {wallet, amount: txp?.amount},
              txp,
              getState,
            });
          }
          return resolve(createdTxp);
        },
        null,
      );
    });
  };

export const publishTx = (
  wallet: Wallet,
  txp: any,
): Promise<Partial<TransactionProposal>> => {
  return new Promise((resolve, reject) => {
    wallet.publishTxProposal({txp}, (err: Error, publishedProposal: any) => {
      if (err) {
        return reject(err);
      }
      resolve(publishedProposal);
    });
  });
};

export const signTx = (
  wallet: Wallet,
  key: Key,
  txp: any,
  password?: string,
): Promise<Partial<TransactionProposal>> => {
  return new Promise(async (resolve, reject) => {
    try {
      const rootPath = wallet.getRootPath();
      const signatures = await key.methods?.sign(rootPath, txp, password);

      resolve(await pushSignaturesWithPayProFallback(wallet, txp, signatures));
    } catch (err) {
      reject(err);
    }
  });
};

export const broadcastTx = (
  wallet: Wallet,
  txp: TransactionProposal,
): Promise<Partial<TransactionProposal>> => {
  return new Promise(async (resolve, reject) => {
    wallet.broadcastTxProposal(txp, (err: Error, broadcastedTxp: any) => {
      if (err) {
        return reject(err);
      }
      resolve(broadcastedTxp);
    });
  });
};

export const removeTxp = (wallet: Wallet, txp: TransactionProposal) => {
  return new Promise<void>((resolve, reject) => {
    wallet.removeTxProposal(txp, (err: Error) => {
      if (err) {
        return reject(err);
      }
      resolve();
    });
  });
};

const formatAmounts = (
  dispatch: any,
  wallet: any,
  amount: number | string,
  fullRequiredPrecision = false,
): {formatAvailableAmount: string; formatRequiredAmount: string} => {
  const hasMoreThanSixDecimalDigits = (value: number | string): boolean => {
    const decimalPart = value.toString().split('.')[1];
    return !!decimalPart && decimalPart.length > 6;
  };

  const _formatAvailableAmount = dispatch(
    FormatAmountStr(
      wallet.currencyAbbreviation,
      wallet.chain,
      wallet.tokenAddress,
      Number(wallet.balance.satSpendable),
      false,
    ),
  );

  const _formatRequiredAmount = dispatch(
    FormatAmountStr(
      wallet.currencyAbbreviation,
      wallet.chain,
      wallet.tokenAddress,
      amount,
      fullRequiredPrecision,
    ),
  );

  const formatAvailableAmount = hasMoreThanSixDecimalDigits(
    Number(wallet.balance.satSpendable),
  )
    ? `~${_formatAvailableAmount}`
    : _formatAvailableAmount;

  const formatRequiredAmount = hasMoreThanSixDecimalDigits(amount)
    ? `~${_formatRequiredAmount}`
    : _formatRequiredAmount;

  return {formatAvailableAmount, formatRequiredAmount};
};

const generateInsufficientFundsError = (
  dispatch: any,
  wallet: Wallet,
  amount: number,
  onDismiss?: () => void,
) => {
  const {formatAvailableAmount, formatRequiredAmount} = formatAmounts(
    dispatch,
    wallet,
    amount,
  );
  let errMsg = IsVMChain(wallet.chain)
    ? t(
        'You are trying to send more funds than you have available.\n\nTrying to send:\nAvailable to send:',
        {
          formatRequiredAmount,
          formatAvailableAmount,
        },
      )
    : t(
        'You are trying to send more funds than you have available. Make sure you do not have funds locked by pending transaction proposals.\n\nTrying to send:\nAvailable to send:',
        {
          formatRequiredAmount,
          formatAvailableAmount,
        },
      );
  const handleDismiss: () => void =
    typeof onDismiss === 'function' ? onDismiss : () => {};

  return CustomErrorMessage({
    title: t('Insufficient funds'),
    code: BWCErrorName.INSUFFICIENT_FUNDS,
    errMsg: errMsg,
    action: onDismiss,
    cta: [
      {
        text: t('Buy Crypto'),
        action: () => {
          dispatch(
            Analytics.track('Clicked Buy Crypto', {
              context: 'errorBottomNotification',
            }),
          );
          navigationRef.navigate(ExternalServicesScreens.ROOT_BUY_AND_SELL, {
            amount: 100,
            fromWallet: wallet,
            context: 'buyCrypto',
          });
        },
        primary: true,
      },

      {
        text: t('Maybe Later'),
        action: handleDismiss,
        primary: false,
      },
    ],
  });
};

const generateInsufficientConfirmedFundsError = (onDismiss?: () => void) => {
  const handleDismiss: () => void =
    typeof onDismiss === 'function' ? onDismiss : () => {};
  return CustomErrorMessage({
    code: BWCErrorName.INSUFFICIENT_FUNDS,
    title: t('Insufficient confirmed funds'),
    errMsg: t(
      'You do not have enough confirmed funds to make this payment. Wait for your pending transactions to confirm or enable "Use unconfirmed funds" in Advanced Settings.',
    ),
    action: onDismiss,
    cta: [
      {
        text: t('APP SETTINGS'),
        action: () => {
          navigationRef.navigate('SettingsHome');
        },
        primary: true,
      },
      {
        text: t('Maybe Later'),
        action: handleDismiss,
        primary: false,
      },
    ],
  });
};

const processInsufficientFunds = async (
  proposalErrorProps: ProposalErrorHandlerProps,
  dispatch: any,
  onDismiss?: () => void,
) => {
  const {tx, txp, getState} = proposalErrorProps;

  if (!tx || !txp || !getState) {
    return GeneralError();
  }

  const {wallet, amount} = tx;
  const {feeLevel} = txp;

  const feeRatePerKb = await getFeeRatePerKb({
    wallet,
    feeLevel: feeLevel || FeeLevels.NORMAL,
  });

  const useConfirmedFunds = !getState().WALLET.useUnconfirmedFunds;
  const amountSat = Number(
    dispatch(
      ParseAmount(
        amount,
        wallet.currencyAbbreviation,
        wallet.chain,
        wallet.tokenAddress,
      ),
    ).amountSat,
  );
  if (useConfirmedFunds && wallet.balance.sat >= amountSat + feeRatePerKb) {
    return generateInsufficientConfirmedFundsError(onDismiss);
  } else {
    return generateInsufficientFundsError(
      dispatch,
      wallet,
      amountSat,
      onDismiss,
    );
  }
};

const processInsufficientFundsForFee = (
  proposalErrorProps: ProposalErrorHandlerProps,
  dispatch: any,
  onDismiss?: () => void,
  errorCode?: string | Error,
  context?: ProposalErrorHandlerContext,
) => {
  const {err, tx, txp, getState} = proposalErrorProps;

  if (!tx || !txp || !getState) {
    return GeneralError();
  }

  const keys = getState().WALLET.keys;
  const {wallet, amount} = tx;
  let toShowAmount = amount;
  let linkedWallet: Wallet | undefined;
  if (IsERCToken(wallet.currencyAbbreviation, wallet.chain)) {
    const match = err.message?.match(
      /RequiredFee:\s*0*([1-9]\d*)(?=\.?(?:\s|$))/,
    );
    const key = keys[wallet.keyId];
    if (match?.[1] && Number.isFinite(Number(match[1])) && key) {
      toShowAmount = match[1];
      linkedWallet = getFullLinkedWallet(key, wallet);
    }
    if (!linkedWallet) {
      return CustomErrorMessage({
        code: typeof errorCode === 'string' ? errorCode : undefined,
        errMsg: BWCErrorMessage(err),
        action: onDismiss,
      });
    }
  }

  const {formatAvailableAmount, formatRequiredAmount} = formatAmounts(
    dispatch,
    linkedWallet ? linkedWallet : wallet,
    toShowAmount,
    true,
  );

  const title =
    IsVMChain(wallet.chain) || IsSVMChain(wallet.chain)
      ? t('Not enough gas for transaction')
      : t('Insufficient funds for fee.');
  const body = IsERCToken(wallet.currencyAbbreviation, wallet.chain)
    ? t(
        'Insufficient funds in your linked wallet to cover the transaction fee.\n\nRequired Gas:\nLinked Wallet Balance:',
        {
          linkedWalletAbbreviation:
            wallet.chain === 'matic' ? 'POL' : wallet.chain.toUpperCase(),
          formatRequiredAmount,
          formatAvailableAmount,
        },
      )
    : t(
        'You have enough funds to make this payment, but your wallet doesn’t have enough to cover the network fees.',
      );

  const ctaAction = [
    {
      text: t('Buy Crypto'),
      action: () => {
        const goToBuyCrypto = async () => {
          dispatch(
            Analytics.track('Clicked Buy Crypto', {
              context: 'errorBottomNotification',
            }),
          );
          if (context && ['sell', 'swap'].includes(context)) {
            navigationRef.goBack();
            await sleep(100);
          }
          navigationRef.navigate(ExternalServicesScreens.ROOT_BUY_AND_SELL, {
            amount: 100,
            fromWallet: IsERCToken(wallet.currencyAbbreviation, wallet.chain)
              ? linkedWallet
              : wallet,
            context: 'buyCrypto',
          });
        };
        goToBuyCrypto();
      },
      primary: true,
    },
  ];

  if (context && ['sell', 'swap'].includes(context)) {
    ctaAction.push({
      text: t('GO BACK'),
      action: () => {
        const goBack = async () => {
          navigationRef.goBack();
          await sleep(100);
        };
        goBack();
      },
      primary: false,
    });
  }

  return CustomErrorMessage({
    title,
    code: typeof errorCode === 'string' ? errorCode : undefined,
    errMsg: body,
    action: onDismiss,
    cta: ctaAction,
  });
};

export const handleCreateTxProposalError =
  (
    proposalErrorProps: ProposalErrorHandlerProps,
    onDismiss?: () => void,
    context?: ProposalErrorHandlerContext,
  ): Effect<Promise<BottomNotificationConfig>> =>
  async dispatch => {
    try {
      const {err} = proposalErrorProps;
      const errorName = getErrorName(err);
      switch (errorName) {
        case BWCErrorName.INSUFFICIENT_FUNDS:
          return await processInsufficientFunds(
            proposalErrorProps,
            dispatch,
            onDismiss,
          );
        case BWCErrorName.INSUFFICIENT_FUNDS_FOR_FEE:
        case BWCErrorName.INSUFFICIENT_ETH_FEE:
        case BWCErrorName.INSUFFICIENT_MATIC_FEE:
        case BWCErrorName.INSUFFICIENT_ARB_FEE:
        case BWCErrorName.INSUFFICIENT_OP_FEE:
        case BWCErrorName.INSUFFICIENT_BASE_FEE:
        case BWCErrorName.INSUFFICIENT_SOL_FEE:
          return processInsufficientFundsForFee(
            proposalErrorProps,
            dispatch,
            onDismiss,
            errorName,
            context,
          );
        default:
          return CustomErrorMessage({
            errMsg: BWCErrorMessage(err),
            title: t('Uh oh, something went wrong'),
            cta: [
              {
                text: t('OK'),
                action: () => onDismiss && onDismiss(),
                primary: true,
              },
            ],
          });
      }
    } catch {
      return GeneralError();
    }
  };

export const createPayProTxProposal =
  async ({
    wallet,
    paymentUrl,
    payProOptions,
    invoice,
    invoiceID,
    customData,
    message,
  }: {
    wallet: Wallet;
    paymentUrl: string;
    payProOptions?: PayProOptions;
    invoice?: Invoice;
    invoiceID?: string;
    customData?: CustomTransactionData;
    message?: string;
  }): Promise<Effect<Promise<any>>> =>
  async dispatch => {
    const payProDetails = await dispatch(
      GetPayProDetails({
        paymentUrl,
        coin: wallet!.currencyAbbreviation,
        chain: wallet!.chain,
      }),
    );
    const confirmScreenParams = await dispatch(
      HandlePayPro({
        payProDetails,
        payProOptions,
        url: paymentUrl,
        coin: wallet!.currencyAbbreviation,
        chain: wallet!.chain,
      }),
    );
    const {
      toAddress: address,
      requiredFeeRate: feePerKb,
      data,
      gasLimit,
      description,
      amount,
    } = confirmScreenParams!;
    const {unitToSatoshi} = dispatch(
      GetPrecision(
        wallet.currencyAbbreviation,
        wallet.chain,
        wallet.tokenAddress,
      ),
    ) || {
      unitToSatoshi: 100000000,
    };
    return await dispatch(
      createProposalAndBuildTxDetails({
        context: 'paypro',
        invoice,
        invoiceID,
        wallet,
        ...(feePerKb && {feePerKb}),
        payProUrl: paymentUrl,
        payProDetails,
        recipient: {address},
        gasLimit,
        data,
        amount: amount / unitToSatoshi,
        ...(customData && {customData}),
        message: message || description,
      }),
    );
  };

export const getSendMaxInfo = ({
  wallet,
  opts,
}: {
  wallet: Wallet;
  opts?: {
    feePerKb?: number;
    excludeUnconfirmedUtxos?: boolean;
    returnInputs?: boolean;
  };
}): Promise<SendMaxInfo> => {
  return new Promise((resolve, reject) => {
    wallet.getSendMaxInfo(opts, (err: Error, sendMaxInfo: SendMaxInfo) => {
      if (err) {
        return reject(err);
      }
      resolve(sendMaxInfo);
    });
  });
};

export const buildEthERCTokenSpeedupTx =
  (wallet: Wallet, transaction: any): Effect<Promise<any>> =>
  dispatch => {
    return new Promise((resolve, reject) => {
      try {
        const {
          currencyAbbreviation,
          network,
          chain,
          credentials: {walletName, walletId},
          keyId,
          tokenAddress,
        } = wallet;

        const {customData, addressTo, nonce, data, gasLimit} = transaction;
        const amount = dispatch(
          FromBaseUnits(
            transaction.amount,
            currencyAbbreviation,
            chain,
            tokenAddress,
          ),
        );
        const recipient = {
          type: 'wallet',
          name: customData ? customData.toWalletName : walletName,
          walletId,
          keyId,
          address: addressTo,
          chain,
        };

        return resolve({
          wallet,
          amount,
          recipient,
          network,
          currency: currencyAbbreviation,
          toAddress: addressTo,
          nonce,
          data,
          gasLimit,
          customData,
          feeLevel: 'urgent',
          context: 'speedupEth' as TransactionOptionsContext,
        });
      } catch (e) {
        return reject(e);
      }
    });
  };

export const buildBtcSpeedupTx =
  (wallet: Wallet, tx: any, address: string): Effect<Promise<any>> =>
  dispatch => {
    return new Promise(async (resolve, reject) => {
      try {
        const {data, customData, txid, size} = tx;

        const {
          currencyAbbreviation,
          network,
          credentials: {walletName, walletId},
          keyId,
        } = wallet;

        const recipient = {
          type: 'wallet',
          name: walletName,
          walletId,
          keyId,
          address,
        };
        const fee = await GetBitcoinSpeedUpTxFee(wallet, size);
        const input = await GetInput(wallet, txid);
        const inputs = [];
        inputs.push(input);
        const {satoshis} = input || {satoshis: 0};
        let amount = satoshis - fee;

        if (amount < 0) {
          return reject('InsufficientFunds');
        }

        if (!input) {
          return reject('NoInput');
        }

        const {unitToSatoshi} = dispatch(
          GetPrecision('btc', 'btc', undefined),
        ) || {
          unitToSatoshi: 100000000,
        };

        amount = amount / unitToSatoshi;

        return resolve({
          wallet,
          data,
          customData,
          name: walletName,
          toAddress: address,
          network,
          currency: currencyAbbreviation,
          amount,
          recipient,
          inputs,
          fee,
          context: 'speedupBtcReceive' as TransactionOptionsContext,
        });
      } catch (e) {
        return reject(e);
      }
    });
  };

export const getTx = (wallet: Wallet, txpid: string): Promise<any> => {
  return new Promise((resolve, reject) => {
    wallet.getTx(txpid, (err: any, txp: Partial<TransactionProposal>) => {
      if (err) {
        return reject(err);
      }
      return resolve(txp);
    });
  });
};

export const getTxByHash = (wallet: Wallet, hash: string): Promise<any> => {
  return new Promise((resolve, reject) => {
    wallet.getTxByHash(hash, (err: any, txp: Partial<TransactionProposal>) => {
      if (err) {
        return reject(err);
      }
      return resolve(txp);
    });
  });
};

export const showNoWalletsModal =
  ({navigation}: {navigation: any}): Effect<void> =>
  async dispatch => {
    dispatch(
      showBottomNotificationModal({
        type: 'info',
        title: t('No compatible wallets'),
        message: t(
          "You currently don't have any wallets capable of sending this payment. Would you like to import one?",
        ),
        enableBackdropDismiss: false,
        actions: [
          {
            text: t('Import Wallet'),
            action: () => {
              dispatch(dismissBottomNotificationModal());
              navigation.dispatch(
                CommonActions.reset({
                  index: 1,
                  routes: [
                    {
                      name: RootStacks.TABS,
                      params: {screen: TabsScreens.HOME},
                    },
                    {
                      name: WalletScreens.CREATION_OPTIONS,
                    },
                  ],
                }),
              );
            },
            primary: true,
          },
          {
            text: t('Maybe Later'),
            action: () => {
              dispatch(dismissBottomNotificationModal());
              while (navigation.canGoBack()) {
                navigation.goBack();
              }
            },
            primary: false,
          },
        ],
      }),
    );
  };

export const checkBiometricForSending =
  (): Effect<Promise<any>> => async dispatch => {
    // preventing for asking biometric again when the app goes to background ( ios only )
    if (Platform.OS === 'ios') {
      dispatch(checkingBiometricForSending(true));
    }
    try {
      const rnBiometrics = new ReactNativeBiometrics({
        allowDeviceCredentials: true,
      });
      const {success} = await rnBiometrics.simplePrompt({
        promptMessage: t('Verify your identity'),
      });
      return success
        ? Promise.resolve()
        : Promise.reject('biometric check failed');
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      dispatch(showBottomNotificationModal(BiometricErrorNotification(errMsg)));
      return Promise.reject('biometric check failed');
    }
  };

export const verifyIdentity =
  (): Effect<Promise<void>> => async (dispatch, getState) => {
    const {biometricLockActive, pinLockActive, showPinModal} = getState().APP;
    if (biometricLockActive) {
      await dispatch(checkBiometricForSending());
      return;
    }
    if (!pinLockActive || showPinModal) {
      throw new Error('PIN verification is unavailable');
    }
    await new Promise<void>((resolve, reject) =>
      dispatch(
        AppActions.showPinModal({
          type: 'check',
          onClose: checked =>
            checked ? resolve() : reject(new Error('PIN check cancelled')),
        }),
      ),
    );
  };

export const sendCrypto =
  (
    loggerContext: string,
    assetContext?: {
      currencyAbbreviation: string;
      chain: string;
      network?: string;
      tokenAddress?: string;
    },
  ): Effect<void> =>
  (dispatch, getState) => {
    const keys = getState().WALLET.keys as Record<string, Key>;
    const walletsWithBalance = Object.values(keys)
      .filter(key => key.backupComplete)
      .flatMap(key => key.wallets)
      .filter(
        wallet =>
          !wallet.hideWallet &&
          !wallet.hideWalletByAccount &&
          !isHiddenByTestnetMode(wallet) &&
          wallet.isComplete() &&
          !wallet.pendingTssSession,
      )
      .filter(wallet => wallet.balance.sat > 0);

    if (!walletsWithBalance.length) {
      dispatch(
        showBottomNotificationModal({
          type: 'warning',
          title: t('No funds available'),
          message: t('You do not have any funds to send.'),
          enableBackdropDismiss: true,
          actions: [
            {
              text: t('Add funds'),
              action: () => {
                dispatch(
                  Analytics.track('Clicked Buy Crypto', {
                    context: loggerContext,
                    coin: assetContext?.currencyAbbreviation || '',
                    chain: assetContext?.chain || '',
                  }),
                );
                navigationRef.navigate(
                  ExternalServicesScreens.ROOT_BUY_AND_SELL,
                  {
                    context: 'buyCrypto',
                    ...(assetContext?.currencyAbbreviation &&
                    assetContext?.chain
                      ? {
                          currencyAbbreviation:
                            assetContext.currencyAbbreviation,
                          chain: assetContext.chain,
                        }
                      : {}),
                  },
                );
              },
              primary: true,
            },
            {
              text: t('Got It'),
              action: () => null,
              primary: false,
            },
          ],
        }),
      );
    } else {
      dispatch(
        Analytics.track('Clicked Send', {
          context: loggerContext,
        }),
      );
      if (assetContext) {
        navigationRef.navigate('GlobalSelect', {context: 'send', assetContext});
      } else {
        navigationRef.navigate('GlobalSendTo');
      }
    }
  };

export const receiveCrypto =
  (
    navigation: NavigationProp<any>,
    loggerContext: string,
    assetContext?: {
      currencyAbbreviation: string;
      chain: string;
      network?: string;
      tokenAddress?: string;
    },
  ): Effect<void> =>
  (dispatch, getState) => {
    const keys = getState().WALLET.keys as Record<string, Key>;
    if (Object.keys(keys).length === 0) {
      dispatch(
        showBottomNotificationModal({
          type: 'warning',
          title: t("Let's create a key"),
          message: t(
            'To start using the app, you need to have a key. You can create or import a key.',
          ),
          enableBackdropDismiss: true,
          actions: [
            {
              text: t('Got It'),
              action: () => null,
              primary: false,
            },
          ],
        }),
      );
    } else {
      const needsBackup = !Object.values(keys).filter(key => key.backupComplete)
        .length;
      if (needsBackup) {
        dispatch(
          showBottomNotificationModal(
            keyBackupRequired(Object.values(keys)[0], navigation, dispatch),
          ),
        );
      } else {
        dispatch(
          Analytics.track('Clicked Receive', {
            context: loggerContext,
          }),
        );
        navigationRef.navigate('GlobalSelect', {
          context: 'receive',
          assetContext,
        });
      }
    }
  };

export const showConfirmAmountInfoSheet =
  (type: 'total' | 'subtotal'): Effect<void> =>
  dispatch => {
    let title: string, message: string, readMoreUrl: string;

    switch (type) {
      case 'total':
        title = t('Total');
        message = t(
          'The total amount is the subtotal amount plus transaction fees.',
        );
        readMoreUrl = URL.HELP_MINER_FEES;
        break;
      case 'subtotal':
        title = t('Subtotal');
        message = t(
          'For BitPay invoices the subtotal amount is the product or service amount plus network costs.',
        );
        readMoreUrl = URL.HELP_PAYPRO_NETWORK_COST;
        break;
      default:
        return;
    }

    dispatch(
      AppActions.showBottomNotificationModal({
        type: 'info',
        title,
        message,
        enableBackdropDismiss: true,
        actions: [
          {
            text: t('Read more'),
            action: async () => {
              await sleep(1000);
              dispatch(openUrlWithInAppBrowser(readMoreUrl));
            },
            primary: true,
          },
          {
            text: t('GOT IT'),
            action: () => {},
          },
        ],
      }),
    );
  };

export const handleSendError =
  ({error, onDismiss}: {error: any; onDismiss?: () => {}}): Effect<boolean> =>
  dispatch => {
    switch (error) {
      case 'invalid password':
        dispatch(showBottomNotificationModal(WrongPasswordError()));
        return true;
      case 'password canceled':
      case 'biometric check failed':
      case 'user denied transaction':
        return true;
      default:
        const errorMessage = error?.message ? BWCErrorMessage(error) : error;
        dispatch(
          AppActions.showBottomNotificationModal(
            CustomErrorMessage({
              title: t('Error'),
              errMsg:
                typeof errorMessage === 'string'
                  ? errorMessage
                  : t('Could not send transaction'),
              action: () => onDismiss && onDismiss(),
            }),
          ),
        );
        return false;
    }
  };

function getTokenAddressForOffchainWallet(wallet: Wallet | WalletRowProps) {
  return SupportedTokenOptions.find(
    ({currencyAbbreviation}) =>
      currencyAbbreviation === wallet.currencyAbbreviation.toLowerCase(),
  )?.tokenAddress;
}
