import React from 'react';
import {StyleProp, StyleSheet, View, ViewStyle} from 'react-native';
import {useTheme} from '../../../../contexts';
import {ScreenGutter} from '../../../../components/styled/Containers';
import {BaseText} from '../../../../components/styled/Text';
import {HomeSectionTitle} from './Styled';

interface HomeRowProps {
  title?: string | undefined;
  style?: StyleProp<ViewStyle>;
  label?: string;
  children: React.ReactNode;
}

const styles = StyleSheet.create({
  homeRowContainer: {
    marginBottom: 10,
  },
  header: {
    display: 'flex',
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 0,
    marginRight: parseInt(ScreenGutter, 10),
    marginBottom: 0,
    marginLeft: 16,
    alignItems: 'center',
  },
  headerLeft: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    flexShrink: 1,
  },
  homeSectionTitleContainer: {
    marginRight: 8,
    flexShrink: 1,
  },
  headerLabel: {
    fontWeight: '400',
    fontSize: 12,
  },
  headerLabelContainer: {
    borderWidth: 1,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 50,
    marginLeft: 0,
  },
});

const HomeRowContainer: React.FC<{
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}> = ({style, children}) => (
  <View style={[styles.homeRowContainer, style]}>{children}</View>
);

const Header: React.FC<{children?: React.ReactNode}> = ({children}) => (
  <View style={styles.header}>{children}</View>
);

const HeaderLeft: React.FC<{children?: React.ReactNode}> = ({children}) => (
  <View style={styles.headerLeft}>{children}</View>
);

const HomeSectionTitleContainer: React.FC<{children?: React.ReactNode}> = ({
  children,
}) => <View style={styles.homeSectionTitleContainer}>{children}</View>;

const HeaderLabel: React.FC<React.ComponentProps<typeof BaseText>> = ({
  style,
  ...rest
}) => {
  const theme = useTheme();
  return (
    <BaseText
      style={[styles.headerLabel, {color: theme.colors.textSecondary}, style]}
      {...rest}
    />
  );
};

const HeaderLabelContainer: React.FC<{children?: React.ReactNode}> = ({
  children,
}) => {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.headerLabelContainer,
        {borderColor: theme.colors.borderDefault},
      ]}>
      {children}
    </View>
  );
};

const HomeSection: React.FC<HomeRowProps> = props => {
  const {title, children, style, label} = props;

  return (
    <HomeRowContainer style={style}>
      {title ? (
        <Header>
          <HeaderLeft>
            <HomeSectionTitleContainer>
              <HomeSectionTitle>{title}</HomeSectionTitle>
            </HomeSectionTitleContainer>
            {label ? (
              <HeaderLabelContainer>
                <HeaderLabel>{label}</HeaderLabel>
              </HeaderLabelContainer>
            ) : null}
          </HeaderLeft>
        </Header>
      ) : null}
      {children}
    </HomeRowContainer>
  );
};

export default HomeSection;
