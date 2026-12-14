import React from 'react';
import TestRenderer, {act} from 'react-test-renderer';
import {View} from 'react-native';
import {ThemeProvider} from '../../contexts';
import type {BitPayTheme} from '../../themes/bitpay';
import InteractiveLineChart, {
  CHART_LINE_DIM_MS,
  CHART_LINE_REVEAL_MS,
  REFRESHING_LINE_OPACITY,
} from './InteractiveLineChart';
import {SlateDark} from '../../styles/colors';
import {LightColorRoles} from '../../themes/colorRoles';
import {withTiming} from 'react-native-reanimated';
import {GRAPH_DRAWABLE_EPSILON} from '../../portfolio/core/lineChartMath';

// Minimal Reanimated shared value fake: keeps a plain `value` field (read by
// dependency code and assertions) plus the `get`/`set` API the app code uses.
// A hoisted function declaration so jest.mock factories can call it.
function mockSharedValue<T>(initial: T) {
  const sharedValue = {
    value: initial,
    get: (): T => sharedValue.value,
    set: (next: T | ((current: T) => T)) => {
      sharedValue.value =
        typeof next === 'function'
          ? (next as (current: T) => T)(sharedValue.value)
          : next;
    },
  };
  return sharedValue;
}

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let mockLatestLineGraphProps: any;
let mockLineGraphRenderCount = 0;
let mockTimingCallbacks: Array<(finished: boolean) => void> = [];

jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => true,
}));

jest.mock('react-native-reanimated', () => {
  const ReactLib = require('react');
  const {View: RNView} = require('react-native');
  const createAnimatedComponent = (component: unknown) => component;

  return {
    __esModule: true,
    default: {
      View: RNView,
      createAnimatedComponent,
    },
    createAnimatedComponent,
    Easing: {
      cubic: jest.fn(),
      out: (value: unknown) => value,
    },
    // Fail tests on arguments that Reanimated 4.6 warns about on native.
    useAnimatedProps: (fn: () => unknown, ...dependencies: unknown[]) => {
      expect(dependencies).toHaveLength(0);
      return fn();
    },
    useAnimatedStyle: (fn: () => unknown, ...dependencies: unknown[]) => {
      expect(dependencies).toHaveLength(0);
      return fn();
    },
    useDerivedValue: (fn: () => unknown, ...dependencies: unknown[]) => {
      expect(dependencies).toHaveLength(0);
      const value = fn();
      return {value, get: () => value};
    },
    useSharedValue: (value: unknown) =>
      ReactLib.useRef(mockSharedValue(value)).current,
    cancelAnimation: jest.fn(),
    runOnJS:
      (fn: (...args: unknown[]) => unknown) =>
      (...args: unknown[]) =>
        fn(...args),
    withTiming: jest.fn(
      (
        value: unknown,
        _config?: unknown,
        callback?: (finished: boolean) => void,
      ) => {
        if (callback) {
          mockTimingCallbacks.push(callback);
        }
        return value;
      },
    ),
  };
});

jest.mock('react-native-graph', () => {
  const ReactLib = require('react');
  return {
    LineGraph: (props: any) => {
      mockLatestLineGraphProps = props;
      mockLineGraphRenderCount += 1;
      return ReactLib.createElement('LineGraph', props);
    },
  };
});

jest.mock('react-native-svg', () => {
  const ReactLib = require('react');
  const {View: RNView} = require('react-native');
  const Svg = ({children, ...props}: any) =>
    ReactLib.createElement(RNView, props, children);

  return {
    __esModule: true,
    default: Svg,
    Line: (props: any) => ReactLib.createElement(RNView, props),
  };
});

const theme = {
  dark: false,
  colors: {
    ...LightColorRoles,
    text: '#000000',
  },
};

const points = [
  {date: new Date(1_000), value: 100},
  {date: new Date(2_000), value: 105},
];
const invertedPoints = [
  {date: new Date(1_000), value: 105},
  {date: new Date(2_000), value: 100},
];
const flatZeroPoints = [
  {date: new Date(1_000), value: 0},
  {date: new Date(2_000), value: 0},
];
const flatNonZeroPoints = [
  {date: new Date(1_000), value: 42},
  {date: new Date(2_000), value: 42},
];

const findFirstPointGuideLineContainer = (
  renderer: TestRenderer.ReactTestRenderer,
) =>
  renderer.root.findAll(node => {
    const style = node.props.style;
    return (
      node.props.pointerEvents === 'none' &&
      Array.isArray(style) &&
      style.some(
        styleItem =>
          styleItem &&
          styleItem.position === 'absolute' &&
          styleItem.height === 4,
      )
    );
  })[0];

describe('InteractiveLineChart', () => {
  beforeEach(() => {
    mockLatestLineGraphProps = undefined;
    mockLineGraphRenderCount = 0;
    (withTiming as jest.Mock).mockClear();
  });

  it('passes a plain numeric line thickness to the static graph renderer', () => {
    act(() => {
      TestRenderer.create(
        <ThemeProvider theme={theme}>
          <View>
            <InteractiveLineChart
              points={points}
              color="#000000"
              gradientFillColors={['#ffffff', '#ffffff']}
              animated={false}
              strokeScale={mockSharedValue(0.5) as any}
            />
          </View>
        </ThemeProvider>,
      );
    });

    expect(mockLatestLineGraphProps?.animated).toBe(false);
    expect(typeof mockLatestLineGraphProps?.lineThickness).toBe('number');
    expect(mockLatestLineGraphProps?.lineThickness).toBe(4);
  });

  it('keeps dynamic stroke compensation on the animated graph renderer', () => {
    act(() => {
      TestRenderer.create(
        <ThemeProvider theme={theme}>
          <View>
            <InteractiveLineChart
              points={points}
              color="#000000"
              gradientFillColors={['#ffffff', '#ffffff']}
              animated
              strokeScale={mockSharedValue(0.5) as any}
            />
          </View>
        </ThemeProvider>,
      );
    });

    expect(mockLatestLineGraphProps?.animated).toBe(true);
    expect(mockLatestLineGraphProps?.lineThickness).toEqual(
      expect.objectContaining({
        value: expect.any(Number),
      }),
    );
  });

  it('updates captured scale, thickness and opacity without dependency arrays', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    const renderChart = (
      scale: number | {value: number},
      thickness: number,
      opacity: number,
    ) => (
      <ThemeProvider theme={theme as BitPayTheme}>
        <InteractiveLineChart
          points={points}
          color="#000000"
          gradientFillColors={['#ffffff', '#ffffff']}
          animated
          lineThickness={thickness}
          strokeScale={scale as any}
          showFirstPointGuideLine
          firstPointGuideLineOpacity={opacity}
        />
      </ThemeProvider>
    );

    act(() => {
      renderer = TestRenderer.create(renderChart(0.5, 4, 0.25));
    });
    act(() => {
      renderer.root
        .findByType('LineGraph' as React.ElementType)
        .props.onLayout({
          nativeEvent: {layout: {x: 0, y: 10, width: 300, height: 200}},
        });
    });
    expect(mockLatestLineGraphProps.lineThickness).toBe(8);

    act(() => renderer.update(renderChart(0.25, 3, 0.8)));
    expect(mockLatestLineGraphProps.lineThickness).toBe(12);
    expect(findFirstPointGuideLineContainer(renderer).props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({opacity: 0.8})]),
    );
    const guideLine = renderer.root.findAll(
      node => node.props.stroke === SlateDark && node.props.animatedProps,
    )[0];
    expect(guideLine.props.animatedProps.strokeWidth).toBe(4);

    const sharedScale = mockSharedValue(0.5);
    act(() => renderer.update(renderChart(sharedScale, 3, 0.8)));
    expect(mockLatestLineGraphProps.lineThickness.value).toBeCloseTo(
      3 / Math.pow(0.5, 0.9),
    );
    sharedScale.value = 0.25;
    act(() => renderer.update(renderChart(sharedScale, 3, 0.8)));
    expect(mockLatestLineGraphProps.lineThickness.value).toBeCloseTo(
      3 / Math.pow(0.25, 0.9),
    );
    act(() => renderer.unmount());
  });

  it('passes an explicit y range for flat zero series without changing point values', () => {
    act(() => {
      TestRenderer.create(
        <ThemeProvider theme={theme}>
          <View>
            <InteractiveLineChart
              points={flatZeroPoints}
              color="#000000"
              gradientFillColors={['#ffffff', '#ffffff']}
            />
          </View>
        </ThemeProvider>,
      );
    });

    expect(
      mockLatestLineGraphProps?.points.map((point: any) => point.value),
    ).toEqual([0, 0]);
    expect(mockLatestLineGraphProps?.range).toEqual({
      y: {min: -GRAPH_DRAWABLE_EPSILON, max: GRAPH_DRAWABLE_EPSILON},
    });
  });

  it('passes a padded y range for flat non-zero series', () => {
    act(() => {
      TestRenderer.create(
        <ThemeProvider theme={theme}>
          <View>
            <InteractiveLineChart
              points={flatNonZeroPoints}
              color="#000000"
              gradientFillColors={['#ffffff', '#ffffff']}
            />
          </View>
        </ThemeProvider>,
      );
    });

    expect(
      mockLatestLineGraphProps?.points.map((point: any) => point.value),
    ).toEqual([42, 42]);
    expect(mockLatestLineGraphProps?.range).toEqual({
      y: {min: 41.958, max: 42.042},
    });
  });

  it('does not pass an explicit y range for non-flat series', () => {
    act(() => {
      TestRenderer.create(
        <ThemeProvider theme={theme}>
          <View>
            <InteractiveLineChart
              points={points}
              color="#000000"
              gradientFillColors={['#ffffff', '#ffffff']}
            />
          </View>
        </ThemeProvider>,
      );
    });

    expect(mockLatestLineGraphProps?.range).toBeUndefined();
  });

  it('waits until the first point guide line position is initialized before rendering it', () => {
    let renderer!: TestRenderer.ReactTestRenderer;

    act(() => {
      renderer = TestRenderer.create(
        <ThemeProvider theme={theme}>
          <View>
            <InteractiveLineChart
              points={points}
              color="#000000"
              gradientFillColors={['#ffffff', '#ffffff']}
              showFirstPointGuideLine
            />
          </View>
        </ThemeProvider>,
      );
    });

    expect(
      renderer.root.findAll(
        node =>
          node.props.stroke === SlateDark &&
          node.props.strokeLinecap === 'butt',
      ),
    ).toHaveLength(0);

    act(() => {
      renderer.root.findByType('LineGraph').props.onLayout({
        nativeEvent: {layout: {x: 0, y: 10, width: 300, height: 200}},
      });
    });

    const guideLines = renderer.root.findAll(
      node =>
        node.props.stroke === SlateDark && node.props.strokeLinecap === 'butt',
    );
    expect(guideLines.length).toBeGreaterThan(0);

    const guideLineContainer = findFirstPointGuideLineContainer(renderer);
    expect(guideLineContainer?.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({top: 204})]),
    );
  });

  it('keeps the first point guide line hidden while the graph line is hidden for loading', () => {
    let renderer!: TestRenderer.ReactTestRenderer;

    act(() => {
      renderer = TestRenderer.create(
        <ThemeProvider theme={theme}>
          <View>
            <InteractiveLineChart
              points={points}
              color="#000000"
              gradientFillColors={['#ffffff', '#ffffff']}
              showFirstPointGuideLine
              isLoading
              hideLineWhileLoading
            />
          </View>
        </ThemeProvider>,
      );
    });

    act(() => {
      renderer.root.findByType('LineGraph').props.onLayout({
        nativeEvent: {layout: {x: 0, y: 10, width: 300, height: 200}},
      });
    });

    expect(
      renderer.root.findAll(
        node =>
          node.props.stroke === SlateDark &&
          node.props.strokeLinecap === 'butt',
      ),
    ).toHaveLength(0);
  });

  it('applies first point guide line opacity', () => {
    let renderer!: TestRenderer.ReactTestRenderer;

    act(() => {
      renderer = TestRenderer.create(
        <ThemeProvider theme={theme}>
          <View>
            <InteractiveLineChart
              points={points}
              color="#000000"
              gradientFillColors={['#ffffff', '#ffffff']}
              showFirstPointGuideLine
              firstPointGuideLineOpacity={0.25}
            />
          </View>
        </ThemeProvider>,
      );
    });

    act(() => {
      renderer.root.findByType('LineGraph').props.onLayout({
        nativeEvent: {layout: {x: 0, y: 10, width: 300, height: 200}},
      });
    });

    const guideLineContainer = findFirstPointGuideLineContainer(renderer);
    expect(guideLineContainer?.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({opacity: 0.25})]),
    );
  });

  it('aligns the first point guide line with the explicit flat zero y range', () => {
    let renderer!: TestRenderer.ReactTestRenderer;

    act(() => {
      renderer = TestRenderer.create(
        <ThemeProvider theme={theme}>
          <View>
            <InteractiveLineChart
              points={flatZeroPoints}
              color="#000000"
              gradientFillColors={['#ffffff', '#ffffff']}
              showFirstPointGuideLine
            />
          </View>
        </ThemeProvider>,
      );
    });

    act(() => {
      renderer.root.findByType('LineGraph').props.onLayout({
        nativeEvent: {layout: {x: 0, y: 10, width: 300, height: 200}},
      });
    });

    const guideLineContainer = findFirstPointGuideLineContainer(renderer);
    expect(guideLineContainer?.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({top: 108})]),
    );
  });

  it('animates the first point guide line between computed chart positions', () => {
    let renderer!: TestRenderer.ReactTestRenderer;

    const renderChart = (chartPoints: typeof points) => (
      <ThemeProvider theme={theme}>
        <View>
          <InteractiveLineChart
            points={chartPoints}
            color="#000000"
            gradientFillColors={['#ffffff', '#ffffff']}
            showFirstPointGuideLine
          />
        </View>
      </ThemeProvider>
    );

    act(() => {
      renderer = TestRenderer.create(renderChart(points));
    });

    act(() => {
      renderer.root.findByType('LineGraph').props.onLayout({
        nativeEvent: {layout: {x: 0, y: 10, width: 300, height: 200}},
      });
    });

    expect(withTiming).not.toHaveBeenCalled();

    act(() => {
      renderer.update(renderChart(invertedPoints));
    });

    expect(withTiming).toHaveBeenCalledWith(
      -192,
      expect.objectContaining({duration: 260}),
    );

    const guideLineContainer = findFirstPointGuideLineContainer(renderer);
    expect(guideLineContainer?.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({top: 204})]),
    );
  });

  // ANR regression guard: LineGraph's Canvas must not re-render on point selection.
  describe('Skia canvas re-render isolation', () => {
    const renderWithFreshCallbacks = (
      chartPoints: typeof points,
      color = '#000000',
      gradientFillColors: [string, string] = ['#ffffff', '#ffffff'],
    ) => (
      <ThemeProvider theme={theme}>
        <View>
          <InteractiveLineChart
            points={chartPoints}
            color={color}
            gradientFillColors={gradientFillColors}
            onGestureStart={() => {}}
            onGestureEnd={() => {}}
            onPointSelected={() => {}}
          />
        </View>
      </ThemeProvider>
    );

    it('does not re-render the graph when only callback and array props change identity', () => {
      let renderer!: TestRenderer.ReactTestRenderer;

      act(() => {
        renderer = TestRenderer.create(renderWithFreshCallbacks(points));
      });

      const rendersAfterMount = mockLineGraphRenderCount;
      expect(rendersAfterMount).toBeGreaterThan(0);

      act(() => {
        renderer.update(renderWithFreshCallbacks(points));
      });
      act(() => {
        renderer.update(renderWithFreshCallbacks(points));
      });

      expect(mockLineGraphRenderCount).toBe(rendersAfterMount);
    });

    it('still re-renders the graph when the data actually changes', () => {
      let renderer!: TestRenderer.ReactTestRenderer;

      act(() => {
        renderer = TestRenderer.create(renderWithFreshCallbacks(points));
      });

      const rendersAfterMount = mockLineGraphRenderCount;

      act(() => {
        renderer.update(renderWithFreshCallbacks(invertedPoints));
      });

      expect(mockLineGraphRenderCount).toBeGreaterThan(rendersAfterMount);
    });

    it('still re-renders the graph when the theme colour changes', () => {
      let renderer!: TestRenderer.ReactTestRenderer;

      act(() => {
        renderer = TestRenderer.create(renderWithFreshCallbacks(points));
      });

      const rendersAfterMount = mockLineGraphRenderCount;

      act(() => {
        renderer.update(renderWithFreshCallbacks(points, '#ff0000'));
      });

      expect(mockLineGraphRenderCount).toBeGreaterThan(rendersAfterMount);
    });

    it('still re-renders the graph when the gradient colours actually change', () => {
      let renderer!: TestRenderer.ReactTestRenderer;

      act(() => {
        renderer = TestRenderer.create(renderWithFreshCallbacks(points));
      });

      const rendersAfterMount = mockLineGraphRenderCount;

      act(() => {
        renderer.update(
          renderWithFreshCallbacks(points, '#000000', ['#ffffff', '#000000']),
        );
      });

      expect(mockLineGraphRenderCount).toBeGreaterThan(rendersAfterMount);
    });

    it('invokes the latest callbacks even though their identity is memoized away', () => {
      const firstOnPointSelected = jest.fn();
      const latestOnPointSelected = jest.fn();
      const latestOnGestureStart = jest.fn();
      const latestOnGestureEnd = jest.fn();

      const renderWith = (
        onPointSelected: jest.Mock,
        onGestureStart?: jest.Mock,
        onGestureEnd?: jest.Mock,
      ) => (
        <ThemeProvider theme={theme}>
          <View>
            <InteractiveLineChart
              points={points}
              color="#000000"
              gradientFillColors={['#ffffff', '#ffffff']}
              onGestureStart={onGestureStart}
              onGestureEnd={onGestureEnd}
              onPointSelected={onPointSelected}
            />
          </View>
        </ThemeProvider>
      );

      let renderer!: TestRenderer.ReactTestRenderer;

      act(() => {
        renderer = TestRenderer.create(renderWith(firstOnPointSelected));
      });

      act(() => {
        renderer.update(
          renderWith(
            latestOnPointSelected,
            latestOnGestureStart,
            latestOnGestureEnd,
          ),
        );
      });

      act(() => {
        mockLatestLineGraphProps.onPointSelected(points[0]);
        mockLatestLineGraphProps.onGestureStart();
        mockLatestLineGraphProps.onGestureEnd();
      });

      expect(firstOnPointSelected).not.toHaveBeenCalled();
      expect(latestOnPointSelected).toHaveBeenCalledWith(points[0]);
      expect(latestOnGestureStart).toHaveBeenCalledTimes(1);
      expect(latestOnGestureEnd).toHaveBeenCalledTimes(1);
    });
  });
  describe('loading states', () => {
    const findLineLayer = (renderer: TestRenderer.ReactTestRenderer) =>
      renderer.root.findAll(
        node =>
          typeof node.type !== 'string' &&
          Array.isArray(node.props.style) &&
          node.props.style.some(
            (styleItem: any) =>
              styleItem?.position === 'absolute' &&
              styleItem?.justifyContent === 'center',
          ),
      )[0];
    const findHostByTestId = (
      renderer: TestRenderer.ReactTestRenderer,
      testID: string,
    ) =>
      renderer.root.findAll(
        node => typeof node.type === 'string' && node.props.testID === testID,
      );
    const renderChart = (
      props: Partial<React.ComponentProps<typeof InteractiveLineChart>> = {},
    ) => (
      <ThemeProvider theme={theme as BitPayTheme}>
        <View>
          <InteractiveLineChart
            points={points}
            color="#000000"
            gradientFillColors={['#ffffff', '#ffffff']}
            {...props}
          />
        </View>
      </ThemeProvider>
    );

    beforeEach(() => {
      mockTimingCallbacks = [];
      (withTiming as jest.Mock).mockClear();
    });

    it('dims an existing line while refreshing instead of showing an overlay', () => {
      let renderer!: TestRenderer.ReactTestRenderer;
      act(() => {
        renderer = TestRenderer.create(renderChart());
      });
      expect(findLineLayer(renderer).props.pointerEvents).toBe('auto');

      act(() => renderer.update(renderChart({isLoading: true})));

      expect(withTiming).toHaveBeenCalledWith(
        REFRESHING_LINE_OPACITY,
        expect.objectContaining({duration: CHART_LINE_DIM_MS}),
      );
      // The old line stays mounted (react-native-graph morphs it into the
      // next series) and gestures are blocked.
      expect(renderer.root.findAllByType('LineGraph' as any)).toHaveLength(1);
      expect(findLineLayer(renderer).props.pointerEvents).toBe('none');
      expect(
        findHostByTestId(renderer, 'interactive-line-chart-placeholder'),
      ).toHaveLength(0);

      act(() => renderer.update(renderChart({isLoading: false})));
      expect(withTiming).toHaveBeenLastCalledWith(
        1,
        expect.objectContaining({duration: CHART_LINE_REVEAL_MS}),
      );
      act(() => renderer.unmount());
    });

    it('renders the placeholder in place of the line and crossfades it out when data arrives', () => {
      const placeholder = <View testID="test-skeleton" />;
      let renderer!: TestRenderer.ReactTestRenderer;
      act(() => {
        renderer = TestRenderer.create(
          renderChart({
            points: [],
            isLoading: true,
            hideLineWhileLoading: true,
            placeholder,
          }),
        );
      });

      expect(findHostByTestId(renderer, 'test-skeleton')).toHaveLength(1);
      expect(findLineLayer(renderer).props.pointerEvents).toBe('none');

      act(() => renderer.update(renderChart({placeholder: null})));

      // Still mounted while it fades out over the reveal duration.
      expect(findHostByTestId(renderer, 'test-skeleton')).toHaveLength(1);
      expect(withTiming).toHaveBeenCalledWith(
        0,
        expect.objectContaining({duration: CHART_LINE_REVEAL_MS}),
        expect.any(Function),
      );
      expect(withTiming).toHaveBeenCalledWith(
        1,
        expect.objectContaining({duration: CHART_LINE_REVEAL_MS}),
      );
      expect(findLineLayer(renderer).props.pointerEvents).toBe('auto');

      act(() => {
        mockTimingCallbacks.forEach(callback => callback(true));
      });
      expect(findHostByTestId(renderer, 'test-skeleton')).toHaveLength(0);
      act(() => renderer.unmount());
    });
  });
});
