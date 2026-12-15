import {ethers} from 'ethers';
import {abiERC20} from '../../../../wallet-connect/constants/abis';
import {ToCashAddress} from '../../../../../store/wallet/effects/address/address';
import {isSameAddress} from '../../../../../utils/helper-methods';
import {
  IsEVMChain,
  IsSVMChain,
} from '../../../../../store/wallet/utils/currency';
import type {
  Recipient,
  TransactionOptionsContext,
  TransactionProposal,
} from '../../../../../store/wallet/wallet.models';

const UNVERIFIABLE_CONTEXTS: TransactionOptionsContext[] = [
  'paypro',
  'walletConnect',
  'speedupEth',
  'speedupBtcReceive',
  'fromReplaceByFee',
];

const normalizeAddress = (address: string, chain: string) => {
  if (chain === 'bch') {
    return ToCashAddress(address, false);
  }
  return IsEVMChain(chain) ? address.toLowerCase().replace(/^0x/, '') : address;
};

const getERC20TransferRecipient = (data?: string): string | undefined => {
  try {
    const {name, args} = new ethers.utils.Interface(abiERC20).parseTransaction({
      data: data || '0x',
    });
    return name === 'transfer' ? args[0] : undefined;
  } catch {
    return undefined;
  }
};

const isSVMTokenTxp = (txp: Partial<TransactionProposal>) =>
  IsSVMChain(txp.chain!) && !!txp.tokenAddress;

export const getTxpRecipientAddress = (
  txp: Partial<TransactionProposal>,
): string | undefined =>
  isSVMTokenTxp(txp) ? txp.ataOwnerAddress : txp.outputs?.[0]?.toAddress;

export const isTxpSentToRecipient = ({
  txp,
  recipient,
  recipientList,
  context,
}: {
  txp: Partial<TransactionProposal>;
  recipient: Recipient;
  recipientList?: Recipient[];
  context?: TransactionOptionsContext;
}): boolean => {
  if (context && UNVERIFIABLE_CONTEXTS.includes(context)) {
    return true;
  }
  const expectedAddresses = (recipientList || [recipient]).map(
    ({address}) => address,
  );
  const outputs = txp.outputs || [];
  if (!outputs.length || outputs.length !== expectedAddresses.length) {
    return false;
  }
  try {
    const chain = txp.chain!.toLowerCase();
    const isSameRecipient = (address: string | undefined, expected: string) =>
      isSameAddress(
        address && normalizeAddress(address, chain),
        normalizeAddress(expected, chain),
      );
    return outputs.every((output, index) => {
      const expected = expectedAddresses[index];
      if (isSVMTokenTxp(txp)) {
        return (
          !txp.ataOwnerAddress || isSameRecipient(txp.ataOwnerAddress, expected)
        );
      }
      if (!isSameRecipient(output.toAddress, expected)) {
        return false;
      }
      if (IsEVMChain(chain) && txp.tokenAddress) {
        return isSameRecipient(
          getERC20TransferRecipient(output.data),
          expected,
        );
      }
      return true;
    });
  } catch {
    return false;
  }
};
