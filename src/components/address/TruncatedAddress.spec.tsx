import React from 'react';
import {render} from '@test/render';
import TruncatedAddress from './TruncatedAddress';

const BTC_ADDRESS = 'bc1qqwvyq7heggg6qd5wa0hv69ejdx9dua9c2zzv7s';

describe('TruncatedAddress', () => {
  it('keeps the last 6 characters apart from the part that can be cut', () => {
    const {getByText} = render(<TruncatedAddress address={BTC_ADDRESS} />);

    const head = getByText(BTC_ADDRESS.slice(0, -6));
    const tail = getByText('2zzv7s');

    expect(head.props.numberOfLines).toBe(1);
    expect(head.props.ellipsizeMode).toBe('tail');
    expect(tail.props.numberOfLines).toBe(1);
    expect(tail.props.ellipsizeMode).toBeUndefined();
  });

  it('labels the whole address for screen readers', () => {
    const {getByLabelText} = render(<TruncatedAddress address={BTC_ADDRESS} />);

    expect(getByLabelText(BTC_ADDRESS)).toBeTruthy();
  });

  it('shows a short address whole in one text', () => {
    const {getByText} = render(<TruncatedAddress address="r9Z5HG1nSv" />);

    expect(getByText('r9Z5HG1nSv')).toBeTruthy();
  });

  it('renders both parts with the given text component', () => {
    const {Text} = require('react-native');
    const Custom = (props: any) => <Text testID="custom-text" {...props} />;

    const {getAllByTestId} = render(
      <TruncatedAddress address={BTC_ADDRESS} TextComponent={Custom} />,
    );

    expect(getAllByTestId('custom-text')).toHaveLength(2);
  });
});
