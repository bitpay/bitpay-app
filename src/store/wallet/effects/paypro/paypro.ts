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
import {
  TransactionProposal,
  TransactionProposalOutputs,
  Wallet,
} from '../../wallet.models';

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

type PayProEntry = Pick<
  TransactionProposalOutputs,
  'toAddress' | 'amount' | 'data'
>;

const CALLDATA_LAYOUTS: {[selector: string]: {name: string; fields: string[]}} =
  {
    '0x095ea7b3': {name: 'approve', fields: ['spender', 'amount']},
    '0xb6b4af05': {
      name: 'pay',
      fields: [
        'value',
        'gasPrice',
        'expiration',
        'payload',
        'hash',
        'v',
        'r',
        's',
        'tokenContract',
      ],
    },
  };

const formatCalldataWord = (field: string, word: string): string => {
  try {
    if (field === 'spender' || field === 'tokenContract') {
      return `0x${word.slice(24)}`;
    }
    if (['amount', 'value', 'gasPrice', 'v'].includes(field)) {
      return BigInt(`0x${word}`).toString();
    }
    if (field === 'expiration') {
      const seconds = Number(BigInt(`0x${word}`));
      return `${seconds} (${new Date(seconds * 1000).toISOString()})`;
    }
  } catch {}
  return `0x${word}`;
};

const decodeCalldata = (data?: string) => {
  const hex = (data || '').toLowerCase();
  const layout = CALLDATA_LAYOUTS[hex.slice(0, 10)];
  const fields: {[field: string]: string} = {};
  (hex.slice(10).match(/.{1,64}/g) || []).forEach((word, index) => {
    const field = layout?.fields[index] ?? `word${index}`;
    fields[field] = formatCalldataWord(field, word);
  });
  return {
    name: layout?.name ?? (hex.length > 2 ? hex.slice(0, 10) : 'transfer'),
    fields,
  };
};

const describeEntries = (entries: PayProEntry[]) =>
  entries.map(entry => decodeCalldata(entry.data).name).join(', ') || 'none';

const describeEntryChanges = (
  position: number,
  built: PayProEntry,
  sent: PayProEntry,
): string[] => {
  const builtCall = decodeCalldata(built.data);
  const sentCall = decodeCalldata(sent.data);
  const label = `#${position} ${sentCall.name}`;
  const changes: string[] = [];
  if (built.toAddress?.toLowerCase() !== sent.toAddress?.toLowerCase()) {
    changes.push(`${label} to: ${built.toAddress} → ${sent.toAddress}`);
  }
  if (String(built.amount) !== String(sent.amount)) {
    changes.push(`${label} amount: ${built.amount} → ${sent.amount}`);
  }
  if (built.data?.toLowerCase() !== sent.data?.toLowerCase()) {
    if (builtCall.name !== sentCall.name) {
      changes.push(`#${position} call: ${builtCall.name} → ${sentCall.name}`);
    } else {
      const fields = new Set([
        ...Object.keys(builtCall.fields),
        ...Object.keys(sentCall.fields),
      ]);
      fields.forEach(field => {
        if (builtCall.fields[field] !== sentCall.fields[field]) {
          changes.push(
            `${label}.${field}: ${builtCall.fields[field]} → ${sentCall.fields[field]}`,
          );
        }
      });
    }
  }
  return changes;
};

const describePayProChanges = (
  txp: TransactionProposal,
  payProDetails: any,
  built: PayProEntry[],
  sent: PayProEntry[],
): string[] => {
  const changes: string[] = [];
  if (payProDetails.chain?.toLowerCase() !== txp.chain?.toLowerCase()) {
    changes.push(`chain: ${txp.chain} → ${payProDetails.chain}`);
  }
  if (payProDetails.network !== txp.network) {
    changes.push(`network: ${txp.network} → ${payProDetails.network}`);
  }
  if (built.length !== sent.length) {
    changes.push(
      `instruction count: ${built.length} (${describeEntries(built)}) → ${
        sent.length
      } (${describeEntries(sent)})`,
    );
    return changes;
  }
  built.forEach((entry, index) =>
    changes.push(...describeEntryChanges(index + 1, entry, sent[index])),
  );
  return changes;
};

export const reportPayProVerificationFailure = async (
  wallet: Wallet,
  txp: TransactionProposal,
  err: Error,
): Promise<void> => {
  if (!txp.payProUrl || getErrorName(err) !== BWCErrorName.SERVER_COMPROMISED) {
    return;
  }
  const built: PayProEntry[] = txp.outputs || [];
  const lines = [
    `PayPro verification failed for ${txp.payProUrl} (${txp.chain} / ${txp.coin} / ${txp.network})`,
  ];
  let sent: PayProEntry[] = [];
  try {
    const payProDetails: any = await wallet.getPayProV2(txp as any);
    sent = payProDetails?.instructions || [];
    const changes = describePayProChanges(txp, payProDetails, built, sent);
    lines.push(
      `BitPay sent: ${describeEntries(sent)} (${payProDetails?.chain} / ${
        payProDetails?.currency
      } / ${payProDetails?.network})`,
      `We built:    ${describeEntries(built)}`,
      ...(changes.length
        ? ['Changed (we built → BitPay sent):', ...changes.map(c => `  ${c}`)]
        : [
            'No change in the PayPro instructions: the failure came from another check, most likely the proposal signature.',
          ]),
    );
  } catch (fetchErr) {
    lines.push(
      `We built: ${describeEntries(built)}`,
      `Could not ask BitPay again: ${
        fetchErr instanceof Error ? fetchErr.message : String(fetchErr)
      }`,
    );
  }
  const summary = lines.join('\n');
  logManager.error(summary);
  Sentry.captureException(err, {
    level: 'error',
    fingerprint: ['paypro-verification-failed'],
    tags: {paypro: 'verification-failed', chain: txp.chain, coin: txp.coin},
    extra: {summary, weBuilt: built, bitpaySent: sent},
  });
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
