import {useNavigation, useRoute} from '@react-navigation/native';
import React, {useCallback, useEffect, useLayoutEffect, useState} from 'react';
import {useAppDispatch, useAppSelector} from '../../../utils/hooks';
import {
  BaseText,
  H4,
  H5,
  H6,
  InfoDescription,
  InfoHeader,
  InfoTitle,
  TextAlign,
} from '../../../components/styled/Text';
import {CautionBright} from '../../../styles/colors';
import {useTheme as useStyledTheme} from '../../../contexts';
import GhostSvg from '../../../../assets/img/ghost-straight-face.svg';
import AddConnection from '../../../components/add/Add';
import {HeaderTitle} from '../styled/WalletConnectText';
import {
  IconContainer,
  ItemContainer,
  ItemNoteContainer,
  ItemTitleContainer,
} from '../styled/WalletConnectContainers';
import {ScrollView, View, StyleSheet} from 'react-native';
import {SafeAreaView} from '../../../components/safe-area/SafeAreaView';
import {useTranslation} from 'react-i18next';
import FastImage from 'react-native-fast-image';
import haptic from '../../../components/haptic-feedback/haptic';
import {
  dismissBottomNotificationModal,
  showBottomNotificationModal,
} from '../../../store/app/app.actions';
import {sleep} from '../../../utils/helper-methods';
import {BottomNotificationConfig} from '../../../components/modal/bottom-notification/BottomNotification';
import {CustomErrorMessage} from '../../wallet/components/ErrorMessages';
import {BWCErrorMessage} from '../../../constants/BWCError';
import {walletConnectV2OnDeleteSession} from '../../../store/wallet-connect-v2/wallet-connect-v2.effects';
import {
  getSessionAddresses,
  matchesAccountRoute,
} from '../walletConnectRouting';
import {WCV2SessionType} from '../../../store/wallet-connect-v2/wallet-connect-v2.models';
import {SearchIconContainer} from '../../../components/chain-search/ChainSearch';
import {ignoreGlobalListContextList} from '../../../components/modal/chain-selector/ChainSelector';
import {
  ActionContainer,
  ActiveOpacity,
  Column,
  CtaContainerAbsolute,
  Info,
  InfoImageContainer,
  SearchRoundContainer,
  SearchRoundInput,
  SheetContainer,
} from '../../../components/styled/Containers';
import SearchSvg from '../../../../assets/img/search.svg';
import {buildAccountList} from '../../../store/wallet/utils/wallet';
import {AccountRowProps} from '../../../components/list/AccountListRow';
import {KeyWalletsRowProps} from '../../../components/list/KeyWalletsRow';
import Blockie from '../../../components/blockie/Blockie';
import Settings from '../../../components/settings/Settings';
import SheetModal from '../../../components/modal/base/sheet/SheetModal';
import Button from '../../../components/button/Button';
import DefaultImage from '../../../../assets/img/wallet-connect/default-icon.svg';
import InfoSvg from '../../../../assets/img/info.svg';
import {TouchableOpacity} from '@components/base/TouchableOpacity';

const styles = StyleSheet.create({
  walletConnectConnectionsContainer: {
    flex: 1,
  },
  emptyListContainer: {
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 50,
  },
  accountSettingsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    display: 'flex',
    paddingVertical: 8,
    paddingHorizontal: 10,
    gap: 8,
    borderRadius: 50,
  },
  badge: {
    position: 'absolute',
    borderRadius: 8,
    width: 10,
    height: 10,
    right: 0,
    top: 1,
    backgroundColor: CautionBright,
  },
});

const AccountSettingsContainer = ({
  children,
  activeOpacity,
  onPress,
}: {
  children: React.ReactNode;
  activeOpacity?: number;
  onPress?: () => void;
}) => {
  const theme = useStyledTheme();
  return (
    <TouchableOpacity
      activeOpacity={activeOpacity}
      onPress={onPress}
      style={[
        styles.accountSettingsContainer,
        {backgroundColor: theme.colors.bgSubtle},
      ]}>
      {children}
    </TouchableOpacity>
  );
};

const Badge = () => <View style={styles.badge} />;

export type WalletConnectConnectionsParamList = {
  showSuccessPopup?: boolean;
};

const WalletConnectConnections = () => {
  const {t} = useTranslation();
  const navigation = useNavigation();
  const theme = useStyledTheme();
  const route = useRoute();
  const [showSessionOptions, setShowSessionOptions] = useState(false);
  const [imageError, setImageError] = useState({});
  const sessions: WCV2SessionType[] = useAppSelector(
    ({WALLET_CONNECT_V2}) => WALLET_CONNECT_V2.sessions,
  );
  const requests = useAppSelector(
    ({WALLET_CONNECT_V2}) => WALLET_CONNECT_V2.requests,
  );
  const [selectedSession, setSelectedSession] = useState<
    WCV2SessionType | undefined
  >();
  const defaultAltCurrency = useAppSelector(({APP}) => APP.defaultAltCurrency);

  const [searchVal, setSearchVal] = useState('');
  const placeHolderTextColor = theme.colors.textPlaceholder;

  const selectedChainFilterOption = useAppSelector(({APP}) =>
    ignoreGlobalListContextList.includes('walletconnect')
      ? APP.selectedLocalChainFilterOption
      : APP.selectedChainFilterOption,
  );

  const dispatch = useAppDispatch();
  const keys = useAppSelector(({WALLET}) => WALLET.keys);
  const [allKeys, setAllkeys] = useState<KeyWalletsRowProps[]>();

  useEffect(() => {
    const params = route.params as WalletConnectConnectionsParamList;

    if (params?.showSuccessPopup) {
      dispatch(
        showBottomNotificationModal({
          type: 'success',
          title: t('Connected successfully'),
          message: t('You can now return to the dApp'),
          enableBackdropDismiss: true,
          actions: [
            {
              text: t('OK'),
              action: () => {},
              primary: true,
            },
          ],
        }),
      );
      navigation.setParams({showSuccessPopup: undefined});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount to show the success popup passed via route params
  }, [dispatch, navigation, t]);

  const ConnectionItem = ({
    peerName,
    peerIcon,
    peerUrl,
    session,
  }: {
    peerName: string;
    peerIcon: string;
    peerUrl: string;
    session?: WCV2SessionType;
  }) => {
    // @ts-ignore
    const imgError = imageError[peerUrl];
    return (
      <ItemContainer>
        <ItemTitleContainer>
          <IconContainer>
            {peerIcon && !imgError ? (
              <FastImage
                source={{uri: peerIcon}}
                style={{width: 40, height: 40}}
                onError={() => {
                  setImageError({...imageError, [peerUrl]: true});
                }}
              />
            ) : (
              <DefaultImage width={40} height={40} />
            )}
          </IconContainer>
          <Column style={{marginLeft: 16}}>
            <H6>{peerName}</H6>
            <BaseText>{peerUrl}</BaseText>
          </Column>
        </ItemTitleContainer>
        <ItemNoteContainer>
          <Settings
            onPress={() => {
              setShowSessionOptions(true);
              setSelectedSession(session);
            }}
          />
        </ItemNoteContainer>
      </ItemContainer>
    );
  };
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => {
        return (
          <TouchableOpacity
            touchableLibrary={'react-native-gesture-handler'}
            onPress={() => {
              navigation.navigate('WalletConnectRoot', {});
            }}>
            <AddConnection opacity={1} />
          </TouchableOpacity>
        );
      },
    });
  }, [navigation]);

  const showErrorMessage = useCallback(
    async (msg: BottomNotificationConfig) => {
      await sleep(500);
      dispatch(showBottomNotificationModal(msg));
    },
    [dispatch],
  );

  const SessionList = ({
    sessions: sessionList,
  }: {
    sessions: WCV2SessionType[];
  }) => {
    return (
      <>
        {sessionList.map((session, index) => {
          const {peer} = session;
          const sessionsAddresses = getSessionAddresses(session);
          return (
            <View style={{marginVertical: 15}} key={index.toString()}>
              <ConnectionItem
                peerIcon={peer.metadata.icons[0]}
                peerName={peer.metadata.name}
                peerUrl={peer.metadata.url}
                session={session}
              />
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  marginLeft: 52,
                }}>
                {allKeys?.map((key: KeyWalletsRowProps) =>
                  key.accounts.map((account: AccountRowProps) => {
                    if (!sessionsAddresses.includes(account.receiveAddress)) {
                      return;
                    }

                    const filteredRequests = requests.filter(request =>
                      matchesAccountRoute(request, {
                        selectedAccountAddress: account.receiveAddress,
                        topic: session.topic,
                      }),
                    );
                    return (
                      <AccountSettingsContainer
                        key={account.receiveAddress}
                        activeOpacity={ActiveOpacity}
                        onPress={() => {
                          navigation.navigate('WalletConnectHome', {
                            topic: session?.topic,
                            selectedAccountAddress: account.receiveAddress,
                            keyId: key.key,
                          });
                        }}>
                        <Blockie size={16} seed={account.receiveAddress} />
                        {filteredRequests && filteredRequests.length ? (
                          <Badge />
                        ) : null}
                        <BaseText
                          ellipsizeMode="tail"
                          numberOfLines={1}
                          style={{color: theme.colors.textOnSubtle}}>
                          {account.accountName}
                        </BaseText>
                      </AccountSettingsContainer>
                    );
                  }),
                )}
              </View>
            </View>
          );
        })}
      </>
    );
  };

  const _setAllKeysAndSelectedWallets = () => {
    const sessionsAddresses = sessions.map(getSessionAddresses).flat();

    const formattedKeys = Object.values(keys)
      .map(key => {
        const accountList = buildAccountList(
          key,
          defaultAltCurrency.isoCode,
          {},
          dispatch,
          {
            filterByCustomWallets: key.wallets.filter(({receiveAddress}) => {
              return sessionsAddresses.includes(receiveAddress!);
            }),
            skipFiatCalculations: true,
          },
        ) as AccountRowProps[];

        if (accountList.length === 0) {
          return null;
        }
        return {
          key: key.id,
          keyName: key.keyName || 'My Key',
          backupComplete: key.backupComplete,
          accounts: accountList,
        };
      })
      .filter(item => item !== null) as KeyWalletsRowProps[];
    setAllkeys(formattedKeys);
  };

  useEffect(() => {
    _setAllKeysAndSelectedWallets();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once on mount to build the connected accounts list
  }, []);

  const disconnectAccount = async (session: WCV2SessionType) => {
    haptic('impactLight');
    dispatch(
      showBottomNotificationModal({
        type: 'question',
        title: t('Confirm delete'),
        message: t('Are you sure you want to delete this session?'),
        enableBackdropDismiss: true,
        actions: [
          {
            text: t('DELETE'),
            action: async () => {
              dispatch(dismissBottomNotificationModal());
              await sleep(600);
              try {
                await dispatch(
                  walletConnectV2OnDeleteSession(
                    session.topic,
                    session.pairingTopic,
                  ),
                );
              } catch (err) {
                await showErrorMessage(
                  CustomErrorMessage({
                    errMsg: BWCErrorMessage(err),
                    title: t('Uh oh, something went wrong'),
                  }),
                );
              }
            },
            primary: true,
          },
          {
            text: t('GO BACK'),
            action: () => {},
          },
        ],
      }),
    );
  };

  const disconnectAccounts = async () => {
    haptic('impactLight');
    dispatch(
      showBottomNotificationModal({
        type: 'question',
        title: t('Confirm delete'),
        message: t('Are you sure you want to delete all sessions?'),
        enableBackdropDismiss: true,
        actions: [
          {
            text: t('DELETE'),
            action: async () => {
              dispatch(dismissBottomNotificationModal());
              await sleep(600);
              try {
                for (const session of sessions) {
                  await dispatch(
                    walletConnectV2OnDeleteSession(
                      session.topic,
                      session.pairingTopic,
                    ),
                  );
                }
              } catch (err) {
                await showErrorMessage(
                  CustomErrorMessage({
                    errMsg: BWCErrorMessage(err),
                    title: t('Uh oh, something went wrong'),
                  }),
                );
              }
            },
            primary: true,
          },
          {
            text: t('GO BACK'),
            action: () => {},
          },
        ],
      }),
    );
  };

  return (
    <SafeAreaView style={styles.walletConnectConnectionsContainer}>
      <ScrollView>
        <View style={{marginTop: 20, padding: 16, marginBottom: 100}}>
          <HeaderTitle>{t('Connections')}</HeaderTitle>
          <SearchRoundContainer>
            <SearchIconContainer>
              <SearchSvg height={16} width={16} />
            </SearchIconContainer>
            <SearchRoundInput
              placeholder={t('Search')}
              placeholderTextColor={placeHolderTextColor}
              onChangeText={(text: string) => {
                setSearchVal(text);
              }}
            />
          </SearchRoundContainer>
          {requests && requests.length > 0 ? (
            <Info style={{marginHorizontal: 10, marginTop: 20}}>
              <InfoHeader>
                <InfoImageContainer infoMargin={'0 8px 0 0'}>
                  <InfoSvg />
                </InfoImageContainer>

                <InfoTitle>{t('Pending request')}</InfoTitle>
              </InfoHeader>
              <InfoDescription>
                {t(
                  'Complete or clear pending requests to allow new ones to come in',
                )}
              </InfoDescription>
            </Info>
          ) : null}
          {sessions.length ? (
            <SessionList
              sessions={
                !searchVal && !selectedChainFilterOption
                  ? sessions
                  : [...sessions].filter(session => {
                      return session.peer.metadata.name
                        .toLowerCase()
                        .includes(searchVal.toLowerCase());
                    })
              }
            />
          ) : null}
          {!sessions.length ? (
            <View style={styles.emptyListContainer}>
              <H5>{t("It's a ghost town in here")}</H5>
              <GhostSvg style={{marginTop: 20}} />
            </View>
          ) : null}
        </View>
      </ScrollView>
      {sessions.length > 0 ? (
        <CtaContainerAbsolute background={true}>
          <Button
            buttonStyle="danger"
            buttonOutline={true}
            onPress={async () => {
              haptic('impactLight');
              disconnectAccounts();
            }}>
            {t('Disconnect All')}
          </Button>
        </CtaContainerAbsolute>
      ) : null}

      {selectedSession ? (
        <SheetModal
          modalLibrary={'modal'}
          isVisible={showSessionOptions}
          onBackdropPress={() => {
            setShowSessionOptions(false);
          }}
          placement={'bottom'}>
          <SheetContainer placement={'bottom'} paddingHorizontal={200}>
            <TextAlign align={'center'}>
              <H4>{selectedSession.peer.metadata.name}</H4>
            </TextAlign>
            <ActionContainer>
              <Button
                buttonStyle="danger"
                buttonOutline={true}
                touchableLibrary={'react-native'}
                onPress={async () => {
                  haptic('impactLight');
                  setShowSessionOptions(false);
                  await sleep(1000);
                  disconnectAccount(selectedSession);
                }}>
                {t('Disconnect')}
              </Button>
            </ActionContainer>
          </SheetContainer>
        </SheetModal>
      ) : null}
    </SafeAreaView>
  );
};

export default WalletConnectConnections;
