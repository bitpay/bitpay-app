import {BwcProvider} from '../../../../lib/bwc';
import {BitpaySupportedCoins} from '../../../../constants/currencies';
import {getCurrencyCodeFromCoinAndChain} from '../../../../navigation/bitpay-id/utils/bitpay-id-utils';
import {Effect} from '../../..';
import {logManager} from '../../../../managers/LogManager';
import {t} from 'i18next';
import {BASE_BITPAY_URLS} from '../../../../constants/config';
import {Network} from '../../../../constants';
import * as Sentry from '@sentry/react-native';
import {BWCErrorName, getErrorName} from '../../../../constants/BWCError';
import {TransactionProposal, Wallet} from '../../wallet.models';
import {ethers} from 'ethers';
import {
  abiERC20,
  InvoiceAbi,
} from '../../../../navigation/wallet-connect/constants/abis';
import {IsEVMChain} from '../../utils/currency';

const BWC = BwcProvider.getInstance();

// BWC only accepts a payment request signed by a trusted key for the request's
// domain, so a request to any other host can never succeed. Refuse it before
// contacting the host at all.
const getTrustedPayProDomains = (): string[] =>
  Object.values(BWC.getPayProV2().trustedKeys || {}).flatMap(
    (key: {domains?: string[]}) => key?.domains || [],
  );

const isRegtestBitPayOrigin = (protocol: string, host: string): boolean => {
  const base = BASE_BITPAY_URLS[Network.regtest];
  if (!base) {
    return false;
  }
  try {
    const url = new URL(base);
    return url.protocol === protocol && url.hostname.toLowerCase() === host;
  } catch {
    return false;
  }
};

const getPayProUrlHost = (paymentUrl: string): string | undefined => {
  // URL parsers disagree on backslashes, whitespace and control characters (the
  // RN polyfill reads 'https://bitpay.com\@evil.com' as bitpay.com, BWC's url
  // module as evil.com), so refuse them outright, along with userinfo.
  if (
    typeof paymentUrl !== 'string' ||
    // eslint-disable-next-line no-control-regex
    /[\\\s\u0000-\u001f\u007f]/.test(paymentUrl)
  ) {
    return undefined;
  }
  try {
    const {protocol, username, password, hostname} = new URL(paymentUrl);
    const host = hostname.toLowerCase();
    if (username || password) {
      return undefined;
    }
    // A local regtest BitPay (REGTEST_BASE_BITPAY_URL) may be served over http
    if (protocol !== 'https:' && !isRegtestBitPayOrigin(protocol, host)) {
      return undefined;
    }
    return host;
  } catch {
    return undefined;
  }
};

const assertTrustedPayProUrl = (paymentUrl: string): void => {
  const host = getPayProUrlHost(paymentUrl);
  if (!host || !getTrustedPayProDomains().includes(host)) {
    logManager.warn(
      `PayPro: refused request to untrusted host: ${host || 'invalid URL'}`,
    );
    throw new Error(
      t(
        'This payment request does not come from BitPay and was blocked for your protection.',
      ),
    );
  }
};

export interface PayProPaymentOption {
  chain: string;
  currency: string;
  decimals: number;
  estimatedAmount: number;
  minerFee: number;
  network: string;
  requiredFeeRate: number;
  selected: boolean;
}
export interface PayProOptions {
  time: string;
  expires: string;
  memo: string;
  paymentId: string;
  paymentOptions: PayProPaymentOption[];
  payProUrl: string;
  verified: boolean;
}
export interface SupportedTransactionCurrencies {
  [key: string]: {
    enabled: boolean;
  };
}

export const GetPayProOptions =
  (paymentUrl: string, attempt: number = 1): Effect<Promise<PayProOptions>> =>
  async (dispatch): Promise<PayProOptions> => {
    assertTrustedPayProUrl(paymentUrl);
    logManager.info('PayPro Options: try... ' + attempt);
    const bwc = BWC.getPayProV2();
    const options: any = {
      paymentUrl,
    };
    const payOpts = await bwc.getPaymentOptions(options).catch(async err => {
      let errorStr;
      if (err instanceof Error) {
        errorStr = err.message;
      } else {
        errorStr = JSON.stringify(err);
      }
      logManager.error(`PayPro Options ERR: ${errorStr}`);
      if (attempt <= 3) {
        await new Promise(resolve => setTimeout(resolve, 5000 * attempt));
        return dispatch(GetPayProOptions(paymentUrl, ++attempt));
      } else {
        throw err;
      }
    });
    logManager.info('PayPro Options: SUCCESS', JSON.stringify(payOpts));
    return payOpts;
  };

export const GetPayProDetails =
  (params: {
    paymentUrl: string;
    coin: string;
    chain: string;
    payload?: {address?: string};
    attempt?: number;
  }): Effect<Promise<any>> =>
  async (dispatch): Promise<any> => {
    let {paymentUrl, coin, chain, payload, attempt = 1} = params;
    assertTrustedPayProUrl(paymentUrl);
    logManager.info('PayPro Details: try... ' + attempt);
    const bwc = BWC.getPayProV2();
    const options: any = {
      paymentUrl,
      chain: chain.toUpperCase(),
      currency: getCurrencyCodeFromCoinAndChain(coin.toLowerCase(), chain),
      payload,
    };

    const payDetails = await bwc
      .selectPaymentOption(options)
      .catch(async err => {
        let errorStr;
        if (err instanceof Error) {
          errorStr = err.message;
        } else {
          errorStr = JSON.stringify(err);
        }
        logManager.error(`PayPro Details ERR: ${errorStr}`);
        if (attempt <= 3) {
          await new Promise(resolve => setTimeout(resolve, 5000 * attempt));
          return dispatch(
            GetPayProDetails({
              paymentUrl,
              coin,
              chain,
              payload,
              attempt: ++attempt,
            }),
          );
        } else {
          throw err;
        }
      });
    logManager.info('PayPro Details: SUCCESS', JSON.stringify(payDetails));
    return payDetails;
  };

export const HandlePayPro =
  ({
    payProDetails,
    payProOptions,
    url,
    coin,
    chain,
  }: {
    payProDetails: any;
    payProOptions?: PayProOptions;
    url: string;
    coin: string;
    chain: string;
  }): Effect<Promise<any>> =>
  async (dispatch): Promise<any> => {
    if (!payProDetails) {
      return;
    }
    let invoiceID;
    let requiredFeeRate;

    if (payProDetails.requiredFeeRate) {
      requiredFeeRate = !BitpaySupportedCoins[chain.toLowerCase()].properties
        .isUtxo
        ? payProDetails.requiredFeeRate
        : Math.ceil(payProDetails.requiredFeeRate * 1000);
    }

    try {
      const {memo, network} = payProDetails;
      if (!payProOptions) {
        payProOptions = await dispatch(GetPayProOptions(url));
      }
      const invoiceCurrency = getCurrencyCodeFromCoinAndChain(
        GetInvoiceCurrency(coin).toLowerCase(),
        chain,
      );
      const paymentOptions = payProOptions.paymentOptions;
      const {estimatedAmount, minerFee} = paymentOptions.find(
        option => option?.currency === invoiceCurrency,
      ) as PayProPaymentOption;
      const {outputs, toAddress, data, gasLimit} =
        payProDetails.instructions[0];
      if (coin === 'xrp' && outputs) {
        invoiceID = outputs[0].invoiceID;
      }
      const confirmScreenParams = {
        amount: estimatedAmount,
        toAddress,
        description: memo, // called memo but it's description in app/bws
        data,
        gasLimit,
        invoiceID,
        payPro: payProDetails,
        coin,
        network,
        payProUrl: url,
        requiredFeeRate,
        minerFee,
      };
      return confirmScreenParams;
    } catch (err) {
      let errorStr;
      if (err instanceof Error) {
        errorStr = err.message;
      } else {
        errorStr = JSON.stringify(err);
      }
      logManager.error(`HandlePayPro ERR: ${errorStr}`);
      throw err;
    }
  };

const PAYPRO_REQUERY_TIMEOUT_MS = 10000;

type PayProEntry = {
  toAddress?: string;
  amount?: number | string;
  data?: string;
};

type PayProRequery = {details?: any; error?: string};

export const isBwcPayProVerificationFailureLog = (message: string) =>
  /^\[TXP [^\]]+\] PayPro verification failed: /.test(message);

const errorMessage = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

export const withTimeout = <T>(promise: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(`no reply after ${PAYPRO_REQUERY_TIMEOUT_MS / 1000}s`),
        ),
      PAYPRO_REQUERY_TIMEOUT_MS,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

const pushSignatures = (
  wallet: Wallet,
  txp: TransactionProposal,
  signatures: string[],
) =>
  new Promise<TransactionProposal>((resolve, reject) => {
    wallet.pushSignatures(
      txp as any,
      signatures,
      (err?: Error, signedTxp?: any) =>
        err ? reject(err) : resolve(signedTxp),
      null as any,
    );
  });

const isPayProVerificationError = (txp: TransactionProposal, err: unknown) => {
  try {
    return (
      !!txp?.payProUrl &&
      getErrorName(err as Error) === BWCErrorName.SERVER_COMPROMISED
    );
  } catch {
    return false;
  }
};

export const isEvmProposal = (txp: TransactionProposal) =>
  typeof txp.chain === 'string' && IsEVMChain(txp.chain);

const parseAtomicAmount = (value: unknown): bigint | undefined => {
  if (typeof value === 'bigint') {
    return value >= BigInt(0) ? value : undefined;
  }
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0
      ? BigInt(value)
      : undefined;
  }
  if (
    typeof value === 'string' &&
    /^(0|[1-9]\d*|0x[0-9a-fA-F]+)$/.test(value)
  ) {
    return BigInt(value);
  }
  return undefined;
};

export const passesLegacyPayProCheck = (
  txp: TransactionProposal,
  instructions: any[],
) => {
  const amounts = instructions.map(instruction =>
    parseAtomicAmount(instruction?.amount),
  );
  const proposalAmount = parseAtomicAmount(txp.amount);
  if (
    !amounts.length ||
    proposalAmount === undefined ||
    amounts.some(amount => amount === undefined)
  ) {
    return false;
  }
  return (
    proposalAmount ===
    amounts.reduce((sum: bigint, amount) => sum + (amount as bigint), BigInt(0))
  );
};

const formatCallArgument = (name: string, value: any): string => {
  const text = ethers.BigNumber.isBigNumber(value)
    ? value.toString()
    : String(value);
  if (name === 'expiration') {
    const date = new Date(Number(text) * 1000);
    return isNaN(date.getTime()) ? text : `${text} (${date.toISOString()})`;
  }
  return text;
};

const decodeCall = (data?: string) => {
  for (const abi of [InvoiceAbi, abiERC20]) {
    try {
      const {name, args, functionFragment} = new ethers.utils.Interface(
        abi,
      ).parseTransaction({data: data || '0x'});
      return {
        name,
        args: functionFragment.inputs.map((input, index) => ({
          name: input.name.replace(/^_/, ''),
          value: formatCallArgument(input.name, args[index]),
        })),
      };
    } catch {}
  }
  return undefined;
};

const callName = (data?: string) =>
  decodeCall(data)?.name ??
  (data && data !== '0x' ? data.slice(0, 10) : 'transfer');

const calldataSize = (data?: string) =>
  `${Math.max(((data || '0x').length - 2) / 2, 0)} bytes`;

const proposalEntries = (txp: TransactionProposal): PayProEntry[] =>
  (txp.outputs || []).map(({toAddress, amount, data}) => ({
    toAddress,
    amount,
    data,
  }));

const signedEntries = (
  txp: TransactionProposal,
  instructions: any[],
): PayProEntry[] =>
  isEvmProposal(txp)
    ? instructions.map(instruction =>
        'to' in instruction || 'value' in instruction
          ? {
              toAddress: instruction.to,
              amount: instruction.value,
              data: instruction.data,
            }
          : {
              toAddress: instruction.toAddress,
              amount: instruction.amount,
              data: instruction.data,
            },
      )
    : instructions.flatMap(instruction =>
        Array.isArray(instruction.outputs)
          ? instruction.outputs.map((output: any) => ({
              toAddress: output.address,
              amount: output.amount,
            }))
          : [{toAddress: instruction.toAddress, amount: instruction.amount}],
      );

const listEntries = (txp: TransactionProposal, entries: PayProEntry[]) =>
  entries
    .map(entry =>
      isEvmProposal(txp)
        ? callName(entry.data)
        : `${entry.toAddress} ${entry.amount}`,
    )
    .join(', ') || 'none';

const describeCallChange = (
  label: string,
  proposalData?: string,
  bitpayData?: string,
): string[] => {
  if ((proposalData || '').toLowerCase() === (bitpayData || '').toLowerCase()) {
    return [];
  }
  const proposalCall = decodeCall(proposalData);
  const bitpayCall = decodeCall(bitpayData);
  if (proposalCall && bitpayCall && proposalCall.name === bitpayCall.name) {
    const changes = proposalCall.args
      .map((arg, index) => ({
        name: arg.name,
        proposal: arg.value,
        bitpay: bitpayCall.args[index]?.value,
      }))
      .filter(arg => arg.proposal !== arg.bitpay)
      .map(arg => `${label}.${arg.name}: ${arg.proposal} → ${arg.bitpay}`);
    if (changes.length) {
      return changes;
    }
  }
  return [
    `${label} calldata bytes: ${callName(proposalData)} (${calldataSize(
      proposalData,
    )}) → ${callName(bitpayData)} (${calldataSize(bitpayData)})`,
  ];
};

const describeEvmDifferences = (
  txp: TransactionProposal,
  details: any,
  proposal: PayProEntry[],
  bitpay: PayProEntry[],
): string[] => {
  const differences: string[] = [];
  if (details.chain?.toLowerCase() !== txp.chain?.toLowerCase()) {
    differences.push(`chain: ${txp.chain} → ${details.chain}`);
  }
  if (details.network !== txp.network) {
    differences.push(`network: ${txp.network} → ${details.network}`);
  }
  if (proposal.length !== bitpay.length) {
    differences.push(
      `instructions: ${proposal.length} (${listEntries(txp, proposal)}) → ${
        bitpay.length
      } (${listEntries(txp, bitpay)})`,
    );
    return differences;
  }
  proposal.forEach((entry, index) => {
    const label = `#${index + 1} ${callName(bitpay[index].data)}`;
    if (
      entry.toAddress?.toLowerCase() !== bitpay[index].toAddress?.toLowerCase()
    ) {
      differences.push(
        `${label} to: ${entry.toAddress} → ${bitpay[index].toAddress}`,
      );
    }
    if (String(entry.amount) !== String(bitpay[index].amount)) {
      differences.push(
        `${label} amount: ${entry.amount} → ${bitpay[index].amount}`,
      );
    }
    differences.push(
      ...describeCallChange(label, entry.data, bitpay[index].data),
    );
  });
  return differences;
};

const reportPayProVerificationFailure = (
  err: Error,
  txp: TransactionProposal,
  requery: PayProRequery,
  outcome: string,
  tag: string,
) => {
  try {
    const lines = [
      `Signature push rejected for PayPro proposal ${txp.id} (${txp.payProUrl}, ${txp.chain} / ${txp.coin} / ${txp.network})`,
    ];
    const extra: {[key: string]: unknown} = {};
    try {
      const proposal = proposalEntries(txp);
      extra.proposal = proposal;
      lines.push(
        `Proposal passed to pushSignatures: ${listEntries(txp, proposal)}`,
      );
      if (!requery.details) {
        lines.push(
          `BitPay response to the diagnostic requery: unavailable (${
            requery.error ?? 'no PayPro data'
          })`,
        );
      } else {
        const bitpay = signedEntries(txp, requery.details.instructions);
        extra.bitpayRequery = bitpay;
        lines.push(
          `BitPay response to the diagnostic requery: ${listEntries(
            txp,
            bitpay,
          )} (${requery.details.chain} / ${requery.details.currency} / ${
            requery.details.network
          })`,
        );
        if (!isEvmProposal(txp)) {
          lines.push('Field-by-field comparison is only done for EVM chains.');
        } else {
          const differences = describeEvmDifferences(
            txp,
            requery.details,
            proposal,
            bitpay,
          );
          lines.push(
            ...(differences.length
              ? [
                  'Differences (proposal → BitPay):',
                  ...differences.map(difference => `  ${difference}`),
                ]
              : [
                  "No differences in the EVM fields compared with BitPay's latest reply.",
                ]),
          );
        }
      }
    } catch (describeErr) {
      lines.push(
        `Could not describe the difference: ${errorMessage(describeErr)}`,
      );
    }
    lines.push(`Outcome: ${outcome}`);
    const summary = lines.join('\n');
    logManager.error(summary);
    Sentry.captureException(err, {
      level: 'error',
      fingerprint: ['paypro-verification-failed'],
      tags: {paypro: tag, chain: txp.chain, coin: txp.coin},
      extra: {summary, ...extra},
    });
  } catch {}
};

export const pushSignaturesWithPayProFallback = async (
  wallet: Wallet,
  txp: TransactionProposal,
  signatures: string[],
): Promise<TransactionProposal> => {
  try {
    return await pushSignatures(wallet, txp, signatures);
  } catch (err) {
    if (!isPayProVerificationError(txp, err)) {
      throw err;
    }
    const requery: PayProRequery = {};
    try {
      requery.details = await withTimeout(wallet.getPayProV2(txp as any));
    } catch (requeryErr) {
      requery.error = errorMessage(requeryErr);
    }
    if (
      !isEvmProposal(txp) ||
      !Array.isArray(requery.details?.instructions) ||
      !passesLegacyPayProCheck(txp, requery.details.instructions)
    ) {
      reportPayProVerificationFailure(
        err as Error,
        txp,
        requery,
        'blocked',
        'verification-failed',
      );
      throw err;
    }
    const walletWithoutPayProCheck: Wallet = Object.create(wallet, {
      doNotVerifyPayPro: {value: true},
    });
    let signedTxp: TransactionProposal;
    try {
      signedTxp = await pushSignatures(
        walletWithoutPayProCheck,
        txp,
        signatures,
      );
    } catch (retryErr) {
      reportPayProVerificationFailure(
        err as Error,
        txp,
        requery,
        `signature push rejected again on retry (${errorMessage(retryErr)})`,
        'verification-retry-failed',
      );
      throw retryErr;
    }
    reportPayProVerificationFailure(
      err as Error,
      txp,
      requery,
      "signature push succeeded on retry without BWC's PayPro check (14.47 total-amount rule passed)",
      'verification-bypassed',
    );
    return signedTxp;
  }
};

export const GetInvoiceCurrency = (c: string) => {
  switch (c.toUpperCase()) {
    case 'USDP':
      return 'PAX'; // TODO workaround. Remove this when usdp is accepted as an option
    case 'POL':
      return 'MATIC'; // TODO workaround. Remove this when POL is accepted as an option
    default:
      return c;
  }
};
