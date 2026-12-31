const loadAnimation = (isDesktop: boolean) => {
  let animation: string | undefined;
  jest.isolateModules(() => {
    jest.doMock('./index', () => ({
      ...jest.requireActual('./index'),
      IS_DESKTOP: isDesktop,
    }));
    animation = require('./NavigationOptions').baseNavigatorOptions.animation;
  });
  return animation;
};

describe('baseNavigatorOptions', () => {
  it('switches screens without animation on desktop only', () => {
    expect(loadAnimation(true)).toBe('none');
    expect(loadAnimation(false)).toBe('default');
  });
});
