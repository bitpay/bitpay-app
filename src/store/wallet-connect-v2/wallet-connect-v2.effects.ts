import {Effect} from '..';
import {
  WC_SUPPORTED_CHAINS,
  EIP155_SIGNING_METHODS,
  EIP155_METHODS_NOT_INTERACTION_NEEDED,
  WcSupportedChain,
  WALLETCONNECT_V2_METADATA,
  WALLET_CONNECT_SUPPORTED_CHAINS,
  WC_EVENTS,
  SOLANA_SIGNING_METHODS,
} from '../../constants/WalletConnectV2';
import {BwcProvider} from '../../lib/bwc';
import {
  AuthTypes,
  ProposalTypes,
  SessionTypes,
  Verify,
} from '@walletconnect/types';
import {
  checkEncryptedKeysForEddsaMigration,
  isSameAddress,
  processOtherMethodsRequest,
  processSolanaSwapRequest,
  processSwapRequest,
  sleep,
} from '../../utils/helper-methods';
import {BuildApprovedNamespacesParams, getSdkError} from '@walletconnect/utils';
import {WalletConnectV2Actions} from '.';
import {utils} from 'ethers';
import {
  formatJsonRpcError,
  formatJsonRpcResult,
  JsonRpcResult,
} from '@json-rpc-tools/utils';
import {Key, Wallet} from '../wallet/wallet.models';
import {
  checkBiometricForSending,
  getEstimateGas,
} from '../wallet/effects/send/send';
import {
  dismissDecryptPasswordModal,
  showBottomNotificationModal,
  showDecryptPasswordModal,
} from '../app/app.actions';
import {
  checkEncryptPassword,
  findWalletByAddress,
} from '../wallet/utils/wallet';
import {
  CustomErrorMessage,
  WrongPasswordError,
} from '../../navigation/wallet/components/ErrorMessages';
import {WCV2RequestType, WCV2SessionType} from './wallet-connect-v2.models';
import {ethers, providers} from 'ethers';
import {Core} from '@walletconnect/core';
import {WalletKit, IWalletKit, WalletKitTypes} from '@reown/walletkit';
import {WALLET_CONNECT_V2_PROJECT_ID} from '@env';
import {startInAppNotification} from '../app/app.effects';
import {navigationRef} from '../../Root';
import {sessionProposal} from './wallet-connect-v2.actions';
import {buildApprovedNamespaces} from '@walletconnect/utils';
import {getFeeLevelsUsingBwcClient} from '../wallet/effects/fee/fee';
import {AppActions} from '../app';
import {t} from 'i18next';
import {BottomNotificationConfig} from '../../components/modal/bottom-notification/BottomNotification';
import bs58 from 'bs58';
import {IsSVMChain} from '../wallet/utils/currency';
import {
  getBase64Encoder,
  getTransactionDecoder,
  getCompiledTransactionMessageDecoder,
} from '@solana/kit';
import {logManager} from '../../managers/LogManager';
import {ongoingProcessManager} from '../../managers/OngoingProcessManager';
import {isHiddenByTestnetMode} from '../wallet/utils/testnet';

const BWC = BwcProvider.getInstance();

let core: InstanceType<typeof Core> | undefined;
let web3wallet: IWalletKit;

const getOrCreateCore = (): InstanceType<typeof Core> => {
  if (!core) {
    core = new Core({projectId: WALLET_CONNECT_V2_PROJECT_ID});
  }
  return core!;
};

const checkCredentials = () => {
  return WALLET_CONNECT_V2_PROJECT_ID && WALLETCONNECT_V2_METADATA;
};

export const RETRYABLE_SIGNING_ERRORS: unknown[] = [
  'biometric check failed',
  'invalid password',
  'password canceled',
];

export const formatAuthMessage = ({
  authPayload,
  iss,
}: {
  authPayload: AuthTypes.PayloadParams;
  iss: string;
}) => {
  const message = web3wallet.formatAuthMessage({
    request: authPayload,
    iss,
  });
  return message;
};

export const walletConnectV2approveSessionAuthenticateProposal =
  (
    id: number,
    pairingTopic: string,
    proposalParams: AuthTypes.AuthRequestEventArgs,
    authSigners: (() => Promise<AuthTypes.Cacao>)[],
    verifyContext: Verify.Context | undefined,
  ): Effect<Promise<void>> =>
  dispatch => {
    return new Promise(async (resolve, reject) => {
      try {
        logManager.debug(
          '[WC-V2/walletConnectV2approveSessionAuthenticateProposal]: approving session authenticate proposal with proposal',
        );
        const auths: AuthTypes.Cacao[] = [];
        for (const signAuth of authSigners) {
          auths.push(await signAuth());
        }
        const {session} = await web3wallet.approveSessionAuthenticate({
          id,
          auths,
        });
        if (session) {
          dispatch(
            WalletConnectV2Actions.approveSessionProposal({
              ...session,
              pairingTopic,
              proposalParams,
              accounts: getNamespacesAccounts(session.namespaces),
              chains: getNamespacesChains(session.namespaces),
              verifyContext,
            }),
          );
        }
        dispatch(sessionProposal());
        resolve();
      } catch (err) {
        if (RETRYABLE_SIGNING_ERRORS.includes(err)) {
          return reject(err);
        }
        dispatch(sessionProposal());
        const walletKitAlreadyAnswered =
          err instanceof Error &&
          err.message.startsWith(
            getSdkError('SESSION_SETTLEMENT_FAILED').message,
          );
        if (!walletKitAlreadyAnswered) {
          try {
            await web3wallet.rejectSessionAuthenticate({
              id,
              reason: getSdkError('USER_REJECTED'),
            });
          } catch (rejectErr) {
            const rejectErrMsg =
              rejectErr instanceof Error
                ? rejectErr.message
                : JSON.stringify(rejectErr);
            logManager.warn(
              `[WC-V2/walletConnectV2approveSessionAuthenticateProposal]: could not reject session after approve failure: ${rejectErrMsg}`,
            );
          }
        }
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(
          `[WC-V2/walletConnectV2ApproveSessionProposal]: an error occurred while approving session: ${errMsg}`,
        );
        reject(err);
      }
    });
  };

export const walletConnectV2Init =
  (): Effect<Promise<void>> => async (dispatch, getState) => {
    try {
      logManager.info('walletConnectV2Init: starting...');

      if (!checkCredentials()) {
        logManager.error('walletConnectV2Init: credentials not found');
        return;
      }

      web3wallet = await WalletKit.init({
        core: getOrCreateCore(),
        metadata: WALLETCONNECT_V2_METADATA,
      });
      dispatch(walletConnectV2SubscribeToEvents());

      // remove inactive connections if they exist
      const activeSessions = web3wallet.getActiveSessions();
      const sessions: WCV2SessionType[] | undefined =
        getState().WALLET_CONNECT_V2.sessions;

      Object.values(activeSessions).forEach(activeSession => {
        if (!sessions?.length) {
          return;
        }
        const storedSession = sessions.find(
          s => s.topic === activeSession.topic,
        );
        if (!storedSession) {
          dispatch(walletConnectV2OnDeleteSession(activeSession.topic));
          return;
        }
        dispatch(
          WalletConnectV2UpdateSession({
            ...storedSession,
            namespaces: activeSession.namespaces,
            accounts: getNamespacesAccounts(activeSession.namespaces),
            chains: getNamespacesChains(activeSession.namespaces),
          }),
        );
      });

      logManager.info(
        '[WC-V2/walletConnectV2Init]: client initialized successfully',
      );
    } catch (e) {
      logManager.error(
        `[WC-V2/walletConnectV2Init]: an error occurred while initializing client: ${e}`,
      );
    }
  };

export const walletConnectV2OnSessionProposal =
  (uri: string): Effect<Promise<void>> =>
  async dispatch => {
    return new Promise(async (resolve, reject) => {
      try {
        if (!web3wallet) {
          await dispatch(walletConnectV2Init());
        }
        await web3wallet.pair({uri});
        resolve();
      } catch (e) {
        logManager.error(`[WC-V2/walletConnectV2OnSessionProposal]: ${e}`);
        reject(e);
      }
    });
  };

export const walletConnectV2ApproveSessionProposal =
  (
    id: number,
    relayProtocol: string,
    namespaces: SessionTypes.Namespaces,
    pairingTopic: string,
    proposalParams: ProposalTypes.Struct,
    verifyContext: Verify.Context | undefined,
  ): Effect<Promise<void>> =>
  dispatch => {
    return new Promise(async (resolve, reject) => {
      try {
        logManager.debug(
          `[WC-V2/walletConnectV2ApproveSessionProposal]: approving session with namesapces: ${JSON.stringify(
            namespaces,
          )}`,
        );
        const session = await web3wallet.approveSession({
          id,
          relayProtocol,
          namespaces,
        });
        dispatch(
          WalletConnectV2Actions.approveSessionProposal({
            ...session,
            pairingTopic,
            proposalParams,
            accounts: getNamespacesAccounts(session.namespaces),
            chains: getNamespacesChains(session.namespaces),
            verifyContext,
          }),
        );
        dispatch(sessionProposal());
        resolve();
      } catch (err) {
        try {
          await web3wallet.rejectSession({
            id,
            reason: getSdkError('USER_REJECTED'),
          });
        } catch (rejectErr) {
          const rejectErrMsg =
            rejectErr instanceof Error
              ? rejectErr.message
              : JSON.stringify(rejectErr);
          logManager.warn(
            `[WC-V2/walletConnectV2ApproveSessionProposal]: could not reject session after approve failure: ${rejectErrMsg}`,
          );
        }
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(
          `[WC-V2/walletConnectV2ApproveSessionProposal]: an error occurred while approving session: ${errMsg}`,
        );
        reject(err);
      }
    });
  };

export const walletConnectV2RejectSessionProposal =
  (
    proposal:
      | WalletKitTypes.EventArguments['session_proposal']
      | WalletKitTypes.EventArguments['session_authenticate'],
  ): Effect =>
  async dispatch => {
    try {
      if ('authPayload' in proposal.params) {
        await web3wallet.rejectSessionAuthenticate({
          id: proposal.id,
          reason: getSdkError('USER_REJECTED'),
        });
      } else {
        await web3wallet.rejectSession({
          id: proposal.id,
          reason: getSdkError('USER_REJECTED_METHODS'),
        });
      }
      logManager.info(
        '[WC-V2/walletConnectV2RejectSessionProposal]: session proposal rejection',
      );
      dispatch(sessionProposal());
    } catch {
      logManager.error(
        '[WC-V2/walletConnectV2RejectSessionProposal]: an error occurred while rejecting session.',
      );
    }
  };

export const walletConnectV2SubscribeToEvents =
  (): Effect => (dispatch, getState) => {
    web3wallet.on(
      'session_proposal',
      (proposal: WalletKitTypes.EventArguments['session_proposal']) => {
        dispatch(WalletConnectV2Actions.sessionProposal(proposal));
        dispatch(AppActions.showWalletConnectStartModal());
        logManager.info(
          `[WC-V2/walletConnectV2OnSessionProposal]: session proposal: ${JSON.stringify(
            proposal,
          )}`,
        );
      },
    );
    web3wallet.on(
      'session_request',
      async (event: WalletKitTypes.EventArguments['session_request']) => {
        logManager.info(
          `[WC-V2/walletConnectV2SubscribeToEvents]: new pending request: ${JSON.stringify(
            event,
          )}`,
        );

        const requestedChain =
          WALLET_CONNECT_SUPPORTED_CHAINS[event.params.chainId];
        // A testnet session made earlier stops answering once testnet mode
        // is off, because its wallets are hidden.
        const isChainSupported =
          !!requestedChain && !isHiddenByTestnetMode(requestedChain);
        const isMethodSupported = Object.values({
          ...EIP155_SIGNING_METHODS,
          ...SOLANA_SIGNING_METHODS,
        }).includes(event.params.request.method);

        if (!isChainSupported || !isMethodSupported) {
          try {
            await web3wallet.respondSessionRequest({
              topic: event.topic,
              response: formatJsonRpcError(
                event.id,
                getSdkError(
                  isChainSupported ? 'INVALID_METHOD' : 'UNSUPPORTED_CHAINS',
                ).message,
              ),
            });
          } catch (err) {
            const errMsg =
              err instanceof Error ? err.message : JSON.stringify(err);
            logManager.warn(
              `[WC-V2/walletConnectV2SubscribeToEvents]: could not reject unsupported request: ${errMsg}`,
            );
          }
          return;
        }

        // If method doesn't require user interaction, auto-approve
        if (
          EIP155_METHODS_NOT_INTERACTION_NEEDED.includes(
            event.params.request.method,
          )
        ) {
          await handleAutoApproval(event);
          return;
        }

        // Process the request that requires user interaction
        await handleUserInteraction(event);
      },
    );

    const handleAutoApproval = async (
      event: WalletKitTypes.EventArguments['session_request'],
    ) => {
      const chainId = event?.params?.chainId;

      if (!chainId) {
        return;
      }

      await web3wallet.respondSessionRequest({
        topic: event.topic,
        response: formatJsonRpcResult(event.id, null),
      });

      try {
        if (WC_SUPPORTED_CHAINS[chainId as WcSupportedChain]) {
          await emitSessionEvents(event, chainId);
        } else {
          throw new Error(`The requested chain (${chainId}) is not supported.`);
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(
          `[WC-V2/handleAutoApproval]: an error occurred while emiting session event: ${errMsg}`,
        );
        const bottomNotificationConfig: BottomNotificationConfig =
          CustomErrorMessage({
            errMsg: t(
              'An error occurred while emitting session event: {{errMsg}}',
              {
                errMsg,
              },
            ),
            title: t('Uh oh, something went wrong'),
          });
        dispatch(showBottomNotificationModal(bottomNotificationConfig));
      }
    };

    const handleUserInteraction = async (
      event: WalletKitTypes.EventArguments['session_request'],
    ) => {
      const {name: currentRouteName} =
        (navigationRef.current?.getCurrentRoute() as any) || {};

      try {
        let processedRequestData = {};

        if (
          [
            EIP155_SIGNING_METHODS.ETH_SEND_TRANSACTION,
            EIP155_SIGNING_METHODS.ETH_SIGN_TRANSACTION,
          ].includes(event.params.request.method)
        ) {
          processedRequestData = await dispatch(processSwapRequest(event));
        } else if (
          [
            SOLANA_SIGNING_METHODS.SIGN_TRANSACTION,
            SOLANA_SIGNING_METHODS.SIGN_AND_SEND_TRANSACTION,
          ].includes(event.params.request.method)
        ) {
          processedRequestData = await dispatch(
            processSolanaSwapRequest(event),
          );
        } else {
          processedRequestData = await dispatch(
            processOtherMethodsRequest(event),
          );
        }

        dispatch(
          WalletConnectV2Actions.sessionRequest({
            ...event,
            ...processedRequestData,
            createdOn: Date.now(),
          }),
        );

        if (currentRouteName !== 'WalletConnectHome') {
          await sleep(1000);
          dispatch(
            startInAppNotification(
              'NEW_PENDING_REQUEST',
              event,
              'notification',
            ),
          );
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(`Error processing request ID ${event.id}: ${errMsg}`);
      }
    };

    const emitSessionEvents = async (
      event: WalletKitTypes.EventArguments['session_request'],
      eip155ChainId: string,
    ) => {
      const chainChanged = {
        topic: event.topic,
        event: {
          name: 'chainChanged',
          data: parseInt(eip155ChainId.split(':')[1], 10),
        },
        chainId: eip155ChainId,
      };

      const session: WCV2SessionType | undefined =
        getState().WALLET_CONNECT_V2.sessions.find(
          (sessionItem: WCV2SessionType) => sessionItem.topic === event.topic,
        );

      const address = getNamespacesAccounts(session?.namespaces)
        .find(account => account.startsWith(`${eip155ChainId}:`))
        ?.split(':')[2];

      await web3wallet.emitSessionEvent(chainChanged);

      if (!address) {
        return;
      }

      await web3wallet.emitSessionEvent({
        topic: event.topic,
        event: {name: 'accountsChanged', data: [`${eip155ChainId}:${address}`]},
        chainId: eip155ChainId,
      });
    };

    web3wallet.on(
      'session_delete',
      async (data: WalletKitTypes.EventArguments['session_delete']) => {
        const {topic} = data;
        const session: WCV2SessionType | undefined =
          getState().WALLET_CONNECT_V2.sessions.find(
            (storedSession: WCV2SessionType) => storedSession.topic === topic,
          );
        const {pairingTopic} = session || {};

        dispatch(WalletConnectV2DeleteSessions(topic));
        dispatch(WalletConnectV2UpdateRequests({topic}));

        if (pairingTopic) {
          try {
            await web3wallet.core.pairing.disconnect({topic: pairingTopic});
          } catch (err) {
            const errMsg =
              err instanceof Error ? err.message : JSON.stringify(err);
            logManager.warn(
              `[WC-V2/walletConnectV2SubscribeToEvents]: could not disconnect pairing: ${errMsg}`,
            );
          }
        }

        logManager.info(
          `[WC-V2/walletConnectV2SubscribeToEvents]: session disconnected: ${topic}`,
        );
      },
    );
    web3wallet.on(
      'session_authenticate',
      async (
        proposal: WalletKitTypes.EventArguments['session_authenticate'],
      ) => {
        dispatch(WalletConnectV2Actions.sessionProposal(proposal));
        dispatch(AppActions.showWalletConnectStartModal());
        try {
          logManager.info(
            `[WC-V2/walletConnectV2SubscribeToEvents] auth request: ${JSON.stringify(
              proposal,
            )}`,
          );
        } catch {}
      },
    );
    web3wallet.on(
      'session_request_expire',
      async (
        event: WalletKitTypes.EventArguments['session_request_expire'],
      ) => {
        try {
          logManager.info(
            `[WC-V2/walletConnectV2SubscribeToEvents] session_request_expire: ${JSON.stringify(
              event,
            )}`,
          );
          const requests: WCV2RequestType[] | undefined =
            getState().WALLET_CONNECT_V2.requests;
          const request = requests?.find(({id}) => id === event.id);
          if (request) {
            await dispatch(walletConnectV2RejectCallRequest(request));
          }
        } catch {}
      },
    );
  };

const parseAndFormatChainId = (chainId: string) => {
  const parsedChainId = chainId.startsWith('0x')
    ? parseInt(chainId, 16)
    : parseInt(chainId, 10);

  return `eip155:${parsedChainId}`;
};

const getNamespacesAccounts = (
  namespaces: SessionTypes.Namespaces | undefined,
): string[] => [
  ...new Set(
    Object.values(namespaces || {}).flatMap(
      namespace => namespace.accounts || [],
    ),
  ),
];

const getNamespacesChains = (
  namespaces: SessionTypes.Namespaces | undefined,
): string[] => [
  ...new Set(
    Object.values(namespaces || {}).flatMap(
      namespace => namespace.chains || [],
    ),
  ),
];

export const getAccountAddress = (account: string): string =>
  account.substring(account.indexOf(':', account.indexOf(':') + 1) + 1);

const getAccountsChains = (accounts: string[]): string[] => [
  ...new Set(accounts.map(account => account.split(':').slice(0, 2).join(':'))),
];

const assertAuthorizedSigner =
  (request: WCV2RequestType, wallet: Wallet): Effect<void> =>
  (_dispatch, getState) => {
    const {chainId} = request.params;
    const walletAddress = wallet.receiveAddress;
    const requestAddress = getAddressFrom(request);
    const declaredChainId = request.params.request.params?.[0]?.chainId;
    const supportedChain = WALLET_CONNECT_SUPPORTED_CHAINS[chainId];
    const sessionV2: WCV2SessionType | undefined =
      getState().WALLET_CONNECT_V2.sessions.find(
        (session: WCV2SessionType) => session.topic === request.topic,
      );
    const isAuthorized = getNamespacesAccounts(sessionV2?.namespaces).some(
      account =>
        account.startsWith(`${chainId}:`) &&
        isSameAddress(getAccountAddress(account), walletAddress),
    );
    const matchesRequestedChain =
      !!supportedChain &&
      wallet.chain === supportedChain.chain &&
      wallet.network === supportedChain.network &&
      (declaredChainId === undefined ||
        parseAndFormatChainId(String(declaredChainId)) === chainId);

    if (
      !walletAddress ||
      !isAuthorized ||
      !matchesRequestedChain ||
      !isSameAddress(requestAddress, walletAddress)
    ) {
      throw new Error(
        'This request cannot be signed with the selected account. Reconnect the account and try again.',
      );
    }
  };

export const walletConnectV2ApproveCallRequest =
  (
    request: WCV2RequestType,
    wallet: Wallet,
    response?: JsonRpcResult<string> | (() => Promise<JsonRpcResult<string>>),
  ): Effect<Promise<void>> =>
  dispatch => {
    return new Promise(async (resolve, reject) => {
      const {topic, id} = request;
      let approved: JsonRpcResult<string> | undefined;
      try {
        if (
          !web3wallet
            .getPendingSessionRequests()
            .some(pendingRequest => pendingRequest.id === id)
        ) {
          throw new Error('This request has already been answered.');
        }
        dispatch(assertAuthorizedSigner(request, wallet));
        approved = typeof response === 'function' ? await response() : response;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(
          `[WC-V2/walletConnectV2ApproveCallRequest]: request not approved: ${errMsg}`,
        );
        return reject(err);
      }
      if (!approved) {
        try {
          approved = await dispatch(approveWCRequest(request, wallet));
          logManager.info(
            `[WC-V2/walletConnectV2ApproveCallRequest]: approve response: ${JSON.stringify(
              approved,
            )}`,
          );
        } catch (err) {
          if (RETRYABLE_SIGNING_ERRORS.includes(err)) {
            return reject(err);
          }
          dispatch(WalletConnectV2UpdateRequests({id}));
          const errMsg =
            err instanceof Error ? err.message : JSON.stringify(err);
          logManager.error(
            `[WC-V2/walletConnectV2ApproveCallRequest]: an error occurred while signing call request: ${errMsg}`,
          );
          try {
            await web3wallet.respondSessionRequest({
              topic,
              response: formatJsonRpcError(id),
            });
          } catch (respondErr) {
            const respondErrMsg =
              respondErr instanceof Error
                ? respondErr.message
                : JSON.stringify(respondErr);
            logManager.warn(
              `[WC-V2/walletConnectV2ApproveCallRequest]: could not reject call request after signing failure: ${respondErrMsg}`,
            );
          }
          return reject(err);
        }
      }
      try {
        await web3wallet.respondSessionRequest({
          topic,
          response: approved,
        });
        dispatch(WalletConnectV2UpdateRequests({id}));
        logManager.info(
          '[WC-V2/walletConnectV2ApproveCallRequest]: call request approval',
        );
        await sleep(500);
        resolve();
      } catch (err) {
        dispatch(WalletConnectV2UpdateRequests({id}));
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(
          `[WC-V2/walletConnectV2ApproveCallRequest]: an error occurred while approving call request: ${errMsg}`,
        );
        reject(err);
      }
    });
  };

export const walletConnectV2RejectCallRequest =
  (request: WCV2RequestType): Effect<Promise<void>> =>
  dispatch => {
    return new Promise(async (resolve, reject) => {
      const {id, topic} = request;
      try {
        const response = formatJsonRpcError(
          id,
          getSdkError('USER_REJECTED_METHODS').message,
        );
        await web3wallet.respondSessionRequest({
          topic,
          response,
        });
        dispatch(WalletConnectV2UpdateRequests({id}));
        logManager.info(
          '[WC-V2/walletConnectV2RejectCallRequest]: call request rejection',
        );
        resolve();
      } catch (err) {
        dispatch(WalletConnectV2UpdateRequests({id}));
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(
          `[WC-V2/walletConnectV2RejectCallRequest]: an error occurred while rejecting call request: ${errMsg}`,
        );
        reject(err);
      }
    });
  };

export const walletConnectV2OnDeleteSession =
  (topic: string, pairingTopic?: string): Effect<Promise<void>> =>
  async dispatch => {
    return new Promise(async resolve => {
      try {
        if (!web3wallet) {
          await dispatch(walletConnectV2Init());
        }
        await web3wallet.disconnectSession({
          topic,
          reason: getSdkError('USER_DISCONNECTED'),
        });

        if (pairingTopic) {
          await web3wallet.core.pairing.disconnect({
            topic: pairingTopic,
          });
        }
        dispatch(WalletConnectV2DeleteSessions(topic));
        dispatch(WalletConnectV2UpdateRequests({topic}));
        logManager.info(
          '[WC-V2/walletConnectV2OnDeleteSession]: session disconnected',
        );
        resolve();
      } catch (err) {
        dispatch(WalletConnectV2DeleteSessions(topic));
        dispatch(WalletConnectV2UpdateRequests({topic}));
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.warn(
          `[WC-V2/walletConnectV2OnDeleteSession]: an error occurred while deleting session: ${errMsg}`,
        );
        resolve();
      }
    });
  };

export const walletConnectV2OnUpdateSession =
  ({
    session,
    address,
    selectedWallets,
    action,
  }: {
    session: WCV2SessionType;
    address?: string;
    selectedWallets?: {
      chain: string;
      address: string;
      network: string;
      supportedChain: string;
    }[];
    action: string;
  }): Effect<Promise<void>> =>
  async (dispatch, getState) => {
    try {
      if (!web3wallet) {
        await dispatch(walletConnectV2Init());
      }

      const currentSession: WCV2SessionType | undefined =
        getState().WALLET_CONNECT_V2.sessions.find(
          (storedSession: WCV2SessionType) =>
            storedSession.topic === session.topic,
        );

      if (!currentSession) {
        throw new Error('This connection is no longer available.');
      }

      session = currentSession;

      let namespaces: SessionTypes.Namespaces = {};
      const {namespaces: _namespaces, topic, pairingTopic} = session;
      const _accounts = getNamespacesAccounts(_namespaces);
      let hasAccounts: boolean = false;

      if (action === 'disconnect' && address) {
        const accounts: string[] = _accounts.filter(
          account => !account.includes(address),
        );
        hasAccounts = accounts.length > 0;

        namespaces = buildApprovedNamespaces({
          proposal: session.proposalParams,
          supportedNamespaces: {
            eip155: {
              chains: getAccountsChains(accounts),
              methods: Object.values(EIP155_SIGNING_METHODS),
              events: WC_EVENTS,
              accounts,
            },
          },
        } as BuildApprovedNamespacesParams);
      } else if (action === 'add_accounts' && session) {
        hasAccounts = true;
        const accounts: string[] = [
          ...new Set([
            ..._accounts,
            ...(selectedWallets || []).map(
              selectedWallet =>
                `${selectedWallet.supportedChain}:${selectedWallet.address}`,
            ),
          ]),
        ];
        namespaces = buildApprovedNamespaces({
          proposal: session.proposalParams,
          supportedNamespaces: {
            eip155: {
              chains: getAccountsChains(accounts),
              methods: Object.values(EIP155_SIGNING_METHODS),
              events: WC_EVENTS,
              accounts,
            },
          },
        } as BuildApprovedNamespacesParams);
      }

      if (!hasAccounts) {
        logManager.info(
          "[WC-V2/walletConnectV2OnUpdateSession]: session disconnected. Namespaces accounts don't satisfy requiredNamespaces",
        );
        await dispatch(walletConnectV2OnDeleteSession(topic, pairingTopic));
        Promise.resolve();
      } else {
        await web3wallet.updateSession({
          topic,
          namespaces,
        });
        logManager.info(
          '[WC-V2/walletConnectV2OnUpdateSession]: session updated',
        );
        dispatch(
          WalletConnectV2UpdateSession({
            ...session,
            namespaces,
            accounts: getNamespacesAccounts(namespaces),
            chains: getNamespacesChains(namespaces),
          }),
        );
        Promise.resolve();
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
      logManager.error(
        `[WC-V2/walletConnectV2OnUpdateSession]: an error occurred while updating session: ${errMsg}`,
      );
      if (
        errMsg.includes('No accounts provided for chain') ||
        errMsg.includes('Non conforming namespaces')
      ) {
        throw new Error(
          "This change no longer satisfies the session's required namespaces. Please disconnect the entire session and reconnect.",
        );
      }
      throw err;
    }
  };

const approveWCRequest =
  (
    requestEvent: WCV2RequestType,
    wallet: Wallet,
  ): Effect<Promise<JsonRpcResult<string>>> =>
  dispatch => {
    return new Promise(async (resolve, reject) => {
      try {
        const privKey = (await dispatch<any>(getPrivKey(wallet))) as string;
        const privKeyBuffer = Buffer.from(privKey, 'hex');
        const signer = new ethers.Wallet(privKeyBuffer);
        const {params, id} = requestEvent;
        const {chainId, request} = params;
        const cwcSolTransaction = await BWC.getCore().Transactions.get({
          chain: 'SOL',
        });
        switch (request.method) {
          case EIP155_SIGNING_METHODS.PERSONAL_SIGN:
          case EIP155_SIGNING_METHODS.ETH_SIGN:
            const eth_message = getSignedMessage(requestEvent);
            const eth_signedMessage = await signer.signMessage(eth_message);
            resolve(formatJsonRpcResult(id, eth_signedMessage));
            break;
          case EIP155_SIGNING_METHODS.ETH_SIGN_TYPED_DATA:
          case EIP155_SIGNING_METHODS.ETH_SIGN_TYPED_DATA_V3:
          case EIP155_SIGNING_METHODS.ETH_SIGN_TYPED_DATA_V4:
            const {
              domain,
              message: data,
              types,
            } = getSignedTypedData(requestEvent);
            const signedData = await signer._signTypedData(domain, types, data);
            resolve(formatJsonRpcResult(id, signedData));
            break;
          // deprecated - using bws for sending transaction
          case EIP155_SIGNING_METHODS.ETH_SEND_TRANSACTION:
            const provider = new providers.JsonRpcProvider(
              WC_SUPPORTED_CHAINS[chainId as WcSupportedChain].rpc,
            );
            const sendTransaction = request.params[0];
            if (sendTransaction.gas) {
              sendTransaction.gasLimit = sendTransaction.gas;
              delete sendTransaction.gas;
            }
            if (!sendTransaction.gasLimit) {
              sendTransaction.gasLimit = await getEstimateGas({
                wallet: wallet as Wallet,
                network: wallet.network,
                value: sendTransaction.amount || 0,
                from: sendTransaction.from,
                to: sendTransaction.to,
                data: sendTransaction.data,
                chain: WALLET_CONNECT_SUPPORTED_CHAINS[chainId]?.chain,
              });
            }
            if (sendTransaction.chainId) {
              delete sendTransaction.chainId;
            }
            if (sendTransaction.type) {
              delete sendTransaction.type;
            }

            if (
              !sendTransaction.maxFeePerGas &&
              !sendTransaction.maxPriorityFeePerGas
            ) {
              if (!sendTransaction.gasPrice) {
                const feeLevels = await getFeeLevelsUsingBwcClient(
                  WALLET_CONNECT_SUPPORTED_CHAINS[chainId]?.chain,
                  wallet.network,
                );
                const urgentFee = feeLevels.find(
                  ({level}) => level === 'urgent',
                );
                if (urgentFee?.feePerKb) {
                  sendTransaction.gasPrice = urgentFee?.feePerKb;
                }
              }
            } else {
              sendTransaction.type = 2;
            }
            logManager.info(
              `[WC-V2/approveWCRequest]: ETH_SEND_TRANSACTION: ${JSON.stringify(
                sendTransaction,
              )}`,
            );
            const connectedWallet = signer.connect(provider);
            const {hash} = await connectedWallet.sendTransaction(
              sendTransaction,
            );
            resolve(formatJsonRpcResult(id, hash));
            break;

          case EIP155_SIGNING_METHODS.ETH_SIGN_TRANSACTION:
            const signature = await signer.signTransaction(
              getSignedTransaction(requestEvent),
            );
            resolve(formatJsonRpcResult(id, signature));
            break;

          case SOLANA_SIGNING_METHODS.SIGN_MESSAGE:
            const sol_signedMessage = await cwcSolTransaction.signMessage({
              messageBytes: bs58.decode(request.params.message),
              key: {privKey: bs58.encode(privKeyBuffer)},
            });
            resolve(
              formatJsonRpcResult<any>(id, {signature: sol_signedMessage}),
            );
            break;

          case SOLANA_SIGNING_METHODS.SIGN_TRANSACTION:
          case SOLANA_SIGNING_METHODS.SIGN_AND_SEND_TRANSACTION:
            const {transaction: base64Tx} = request.params;
            const versionedTx = getTransactionDecoder().decode(
              getBase64Encoder().encode(base64Tx),
            );
            const decodedMessage =
              getCompiledTransactionMessageDecoder().decode(
                versionedTx.messageBytes,
              );
            const signerCount = decodedMessage?.header?.numSignerAccounts ?? 1;
            let signedTxBase64: string;
            if (signerCount > 1) {
              signedTxBase64 = await cwcSolTransaction.signPartially({
                tx: base64Tx,
                key: {privKey: bs58.encode(privKeyBuffer)},
              });
            } else {
              signedTxBase64 = await cwcSolTransaction.sign({
                tx: base64Tx,
                key: {privKey: bs58.encode(privKeyBuffer)},
              });
            }
            const signedTransaction = getTransactionDecoder().decode(
              getBase64Encoder().encode(signedTxBase64),
            );
            resolve(
              formatJsonRpcResult<any>(id, {
                transaction: signedTxBase64,
                signature: bs58.encode(
                  // @ts-ignore
                  signedTransaction.signatures[wallet.receiveAddress],
                ),
              }),
            );
            break;

          default:
            throw new Error(getSdkError('INVALID_METHOD').message);
        }
      } catch (err) {
        reject(err);
      }
    });
  };

export const getAddressFrom = (request: WCV2RequestType): string => {
  let addressFrom: string = '';
  const {params: _params} = request;
  if (_params) {
    const {method, params} = _params.request;
    switch (method) {
      case EIP155_SIGNING_METHODS.PERSONAL_SIGN:
        addressFrom = params[1];
        break;
      case EIP155_SIGNING_METHODS.ETH_SEND_TRANSACTION:
        addressFrom = params[0].from;
        break;
      case EIP155_SIGNING_METHODS.ETH_SIGN_TRANSACTION:
        addressFrom = params[0].from;
        break;
      case EIP155_SIGNING_METHODS.ETH_SIGN:
        addressFrom = params[0];
        break;
      case EIP155_SIGNING_METHODS.ETH_SIGN_TYPED_DATA:
      case EIP155_SIGNING_METHODS.ETH_SIGN_TYPED_DATA_V3:
      case EIP155_SIGNING_METHODS.ETH_SIGN_TYPED_DATA_V4:
        addressFrom =
          (params as string[]).find(param => utils.isAddress(param)) || '';
        break;
      case SOLANA_SIGNING_METHODS.SIGN_MESSAGE:
        addressFrom = params?.pubkey;
        break;
      case SOLANA_SIGNING_METHODS.SIGN_TRANSACTION:
      case SOLANA_SIGNING_METHODS.SIGN_AND_SEND_TRANSACTION:
        addressFrom = params?.feePayer || params?.pubkey;
        break;
      default:
        break;
    }
  }
  return addressFrom;
};

export const getPrivKey =
  (wallet: Wallet): Effect<Promise<string>> =>
  (dispatch, getState) => {
    return new Promise(async (resolve, reject) => {
      try {
        const {keys} = getState().WALLET;
        const {biometricLockActive} = getState().APP;
        const key: Key = keys[wallet.keyId];

        let password: string | undefined;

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
                    if (checkEncryptPassword(key, _password)) {
                      dispatch(
                        checkEncryptedKeysForEddsaMigration(key, _password),
                      );
                      dispatch(dismissDecryptPasswordModal());
                      await sleep(500);
                      _resolve(_password);
                    } else {
                      dispatch(dismissDecryptPasswordModal());
                      await sleep(500);
                      dispatch(
                        showBottomNotificationModal(WrongPasswordError()),
                      );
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

        let xPrivKeyHex: string | undefined;
        let priv: any;
        const bitcore = BWC.getBitcore();
        if (IsSVMChain(wallet.chain)) {
          xPrivKeyHex = password
            ? key.methods!.get(password, 'EDDSA').xPrivKey
            : key.properties!.xPrivKeyEDDSA;
          const keyPair = BWC.getCore().Deriver.derivePrivateKeyWithPath(
            wallet.chain,
            wallet.network,
            xPrivKeyHex,
            wallet.getRootPath(),
            '',
          );
          const privKeyHex = Buffer.from(
            bs58.decode(keyPair.privKey!),
          ).toString('hex');
          priv = privKeyHex;
        } else {
          xPrivKeyHex = password
            ? key.methods!.get(password).xPrivKey
            : key.properties!.xPrivKey;
          const xpriv = new bitcore.HDPrivateKey(xPrivKeyHex, wallet.network);
          priv = xpriv
            .deriveChild(`${wallet.getRootPath()}/0/0`)
            .privateKey.toString();
        }
        logManager.info('[WC-V2/getPrivKey]: got the private key successfully');
        resolve(priv);
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : JSON.stringify(err);
        logManager.error(
          `[WC-V2/getPrivKey]: an error occurred while getting private key: ${errMsg}`,
        );
        reject(err);
      }
    });
  };

const convertHexToUtf8 = (value: string) => {
  if (utils.isHexString(value)) {
    return utils.toUtf8String(value);
  }

  return value;
};

// ethers infers the primary type from `types` and rejects EIP712Domain being present
// https://github.com/ethers-io/ethers.js/issues/687#issuecomment-714069471
export const getSignedTypes = (types: any) => {
  const signedTypes: {[key: string]: {name: string; type: string}[]} = {};

  Object.keys(types || {}).forEach(typeName => {
    if (typeName === 'EIP712Domain') {
      return;
    }
    signedTypes[typeName] = types[typeName].map(
      ({name, type}: {name: string; type: string}) => ({name, type}),
    );
  });

  return signedTypes;
};

// the only entry point to what gets typed-data signed: the unfiltered types never
// reach the caller, so the domain type cannot be left in by mistake
export const getSignedTypedData = (request: WCV2RequestType) => {
  const {domain, message, types} =
    getSignTypedDataParamsData(request.params.request.params) || {};

  return {domain: domain || {}, message, types: getSignedTypes(types)};
};

// the exact EIP-712 payload that gets hashed: ethers drops message fields the
// primary type does not declare, and infers the primary type from `types`
export const getTypedDataPayload = (request: WCV2RequestType) => {
  const {domain, message, types} = getSignedTypedData(request);

  return utils._TypedDataEncoder.getPayload(domain, types, message);
};

export const getSignParamsData = (params: string[]): any =>
  params.find(param => !utils.isAddress(param));

// a transaction without chainId is signed pre-EIP-155 and replays on any chain, so
// the authorized chain is always the one that ends up in the signature
export const getSignedTransaction = (request: WCV2RequestType) => {
  const {chainId} = request.params;

  return {
    ...request.params.request.params[0],
    chainId: WC_SUPPORTED_CHAINS[chainId as WcSupportedChain]?.chainId,
  };
};

export const getSignedMessage = (request: WCV2RequestType) => {
  const {method, params} = request.params.request;
  const message =
    method === EIP155_SIGNING_METHODS.PERSONAL_SIGN ? params[0] : params[1];

  if (typeof message !== 'string') {
    throw new Error('Unsupported message parameter');
  }

  return convertHexToUtf8(message);
};

const getSignTypedDataParamsData = (params: string[]) => {
  const data = getSignParamsData(params);

  if (typeof data === 'string') {
    return JSON.parse(data);
  }

  return data;
};

const WalletConnectV2UpdateRequests =
  ({id, topic}: {id?: number; topic?: string}): Effect =>
  (dispatch, getState) => {
    const updatedRequests: WCV2RequestType[] =
      getState().WALLET_CONNECT_V2.requests.filter((request: WCV2RequestType) =>
        id ? request.id !== id : request.topic !== topic,
      );
    dispatch(WalletConnectV2Actions.updateRequests(updatedRequests));
  };

const WalletConnectV2DeleteSessions =
  (topic: string): Effect =>
  (dispatch, getState) => {
    const updatedSessions: WCV2SessionType[] =
      getState().WALLET_CONNECT_V2.sessions.filter(
        (session: WCV2SessionType) => session.topic !== topic,
      );
    dispatch(WalletConnectV2Actions.updateSessions(updatedSessions));
  };

const WalletConnectV2UpdateSession =
  (updatedSession: WCV2SessionType): Effect =>
  (dispatch, getState) => {
    const allSessions: WCV2SessionType[] =
      getState().WALLET_CONNECT_V2.sessions;
    allSessions.forEach((session, index) => {
      if (session.topic === updatedSession.topic) {
        allSessions[index] = updatedSession;
      }
    });
    dispatch(WalletConnectV2Actions.updateSessions([...new Set(allSessions)]));
  };

export const getGasWalletByRequest =
  (
    request: WalletKitTypes.EventArguments['session_request'],
  ): Effect<Wallet | undefined> =>
  (_dispatch, getState) => {
    const sessionV2: WCV2SessionType | undefined =
      getState().WALLET_CONNECT_V2.sessions.find(
        session => session.topic === request?.topic,
      );
    const keys = getState().WALLET.keys;
    const chain =
      request?.params.chainId &&
      WC_SUPPORTED_CHAINS[request.params.chainId]?.chainName;
    const network =
      request?.params.chainId &&
      WC_SUPPORTED_CHAINS[request.params.chainId]?.network;
    const requestAddress = getAddressFrom(request as WCV2RequestType);

    for (const account of getNamespacesAccounts(sessionV2?.namespaces)) {
      const address = getAccountAddress(account);
      if (requestAddress && !isSameAddress(address, requestAddress)) {
        continue;
      }
      const wallet = findWalletByAddress(address, chain, network, keys);
      if (wallet) {
        return wallet;
      }
    }
  };
