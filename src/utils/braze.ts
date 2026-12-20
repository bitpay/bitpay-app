import {
  CaptionedContentCard,
  ClassicContentCard,
  ContentCard,
  ContentCardBase,
} from '@braze/react-native-sdk';

// The app generates a UUID v4 before the device is paired with a BitPay ID.
export const isAnonymousBrazeEid = (eid: string | undefined): boolean =>
  !!eid &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    eid,
  );

export const DEFAULT_CONTENT_CARD_BASE: ContentCardBase = {
  id: '',
  created: 0,
  expiresAt: 0,
  viewed: false,
  clicked: false,
  pinned: false,
  dismissed: false,
  dismissible: false,
  openURLInWebView: false,
  isControl: false,
  extras: {},
};

export const DEFAULT_CLASSIC_CONTENT_CARD: ClassicContentCard = {
  ...DEFAULT_CONTENT_CARD_BASE,
  type: 'Classic',
  title: 'Lorem Ipsum',
  cardDescription: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit',
};

export const isCaptionedContentCard = (
  contentCard: ContentCard,
): contentCard is CaptionedContentCard => {
  return contentCard.type === 'Captioned';
};

export const isClassicContentCard = (
  contentCard: ContentCard,
): contentCard is ClassicContentCard => {
  return contentCard.type === 'Classic';
};

export const isShopWithCrypto = (contentCard: ContentCard) => {
  return contentCard.extras.feed_type === 'shop_with_crypto';
};

export const isDoMore = (contentCard: ContentCard) => {
  return contentCard.extras.feed_type === 'do_more';
};

export const isCardOffer = (contentCard: ContentCard) => {
  return contentCard.extras.feed_type === 'card_promotion';
};

export const isMarketingCarousel = (contentCard: ContentCard) => {
  return contentCard.extras.feed_type === 'marketing_carousel';
};

export const sortNewestFirst = <T extends {created?: number}>(
  a: T,
  b: T,
): number => (b.created ?? 0) - (a.created ?? 0);
