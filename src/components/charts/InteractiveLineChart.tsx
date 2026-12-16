import React from 'react';
import {LayoutChangeEvent, StyleSheet, View} from 'react-native';
import {useIsFocused} from '@react-navigation/native';
import {useTheme} from '../../contexts';
import {LineGraph, type GraphPoint} from 'react-native-graph';
import type {SelectionDotProps} from 'react-native-graph';
import Svg, {Line} from 'react-native-svg';
import Reanimated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {Slate, SlateDark} from '../../styles/colors';
import {isNumberSharedValue, type NumberSharedValue} from './sharedValueGuards';
import {GRAPH_DRAWABLE_EPSILON} from '../../portfolio/core/lineChartMath';

const styles = StyleSheet.create({
  chartContainer: {
    width: '100%',
  },
  chartInner: {
    position: 'relative',
    alignItems: 'stretch',
    justifyContent: 'center',
    height: 220,
  },
  // Fills chartInner exactly so LineGraph's onLayout coordinates (used to
  // position the first point guide line) are unchanged by the wrapper.
  lineLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'stretch',
    justifyContent: 'center',
  },
  placeholderLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
});

/** Opacity of the previous line while a new series is pending. */
export const REFRESHING_LINE_OPACITY = 0.55;
/** Skeleton -> line crossfade, and line restore after a refresh. */
export const CHART_LINE_REVEAL_MS = 220;
/** How quickly an existing line dims when a refresh starts. */
export const CHART_LINE_DIM_MS = 120;

const AnimatedSvgLine = Reanimated.createAnimatedComponent(Line);

const FIRST_POINT_GUIDE_LINE_DASH_LENGTH = 2.5;
const FIRST_POINT_GUIDE_LINE_GAP_LENGTH = 4.1;
const FIRST_POINT_GUIDE_LINE_SVG_HEIGHT = 4;

export type InteractiveLineChartAxisLabelProps = {
  width?: number;
};

export type InteractiveLineChartProps = {
  points: GraphPoint[];
  color: string;
  gradientFillColors: [string, string];
  width?: number;
  lineThickness?: number;
  /**
   * If the chart is being scaled by an ancestor transform, pass that scale here.
   *
   * We use this to compensate stroke widths (and dash pattern) so they appear
   * visually constant even while the chart view itself is being scaled.
   */
  strokeScale?: number | NumberSharedValue;
  /**
   * Optional lower bound for `strokeScale`.
   *
   * When the chart is animated with an ancestor scale transform, the
   * compensated stroke can become much thicker than its base thickness.
   * `react-native-graph` computes the path using a static `verticalPadding`, so
   * if we know the smallest scale the animation can reach we can reserve enough
   * padding up-front to avoid edge clipping without animating layout.
   */
  minStrokeScale?: number;
  /**
   * Blocks gestures. With a visible line the line dims to
   * REFRESHING_LINE_OPACITY (animated) instead of showing an overlay.
   */
  isLoading?: boolean;
  hideLineWhileLoading?: boolean;
  /**
   * Rendered in place of the line (e.g. the ghost line skeleton or error
   * state). When it is removed it crossfades out while the line fades in.
   */
  placeholder?: React.ReactNode;
  enablePanGesture?: boolean;
  panGestureDelay?: number;
  animated?: boolean;
  SelectionDot?: React.ComponentType<SelectionDotProps>;
  TopAxisLabel?: React.ComponentType<InteractiveLineChartAxisLabelProps>;
  BottomAxisLabel?: React.ComponentType<InteractiveLineChartAxisLabelProps>;
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
  onPointSelected?: (point: GraphPoint) => void;
  showFirstPointGuideLine?: boolean;
  firstPointGuideLineColor?: string;
  firstPointGuideLineOpacity?: number | NumberSharedValue;
};

type AxisLabelRendererProps = Record<string, unknown>;
type AxisLabelRenderer = (
  props?: AxisLabelRendererProps,
) => React.ReactElement | null;
type SvgLineAnimatedProps = Partial<React.ComponentProps<typeof Line>>;
type ChartYRange = {
  min: number;
  max: number;
};
type FiniteYRange = ChartYRange & {
  count: number;
};

const getFiniteYRange = (points: GraphPoint[]): FiniteYRange | undefined => {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let count = 0;

  for (const point of points) {
    const value = Number(point?.value);
    if (!Number.isFinite(value)) {
      continue;
    }
    count += 1;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }

  return count ? {min, max, count} : undefined;
};

const getFlatYRange = (points: GraphPoint[]): ChartYRange | undefined => {
  const range = getFiniteYRange(points);
  if (!range || range.count < 2 || range.min !== range.max) {
    return undefined;
  }

  const pad = Math.max(Math.abs(range.min) * 0.001, GRAPH_DRAWABLE_EPSILON);

  return {min: range.min - pad, max: range.max + pad};
};

const InteractiveLineChart = ({
  points,
  color,
  gradientFillColors,
  width,
  lineThickness,
  strokeScale,
  minStrokeScale,
  isLoading,
  hideLineWhileLoading = false,
  placeholder,
  enablePanGesture = true,
  panGestureDelay = 100,
  animated = true,
  SelectionDot,
  TopAxisLabel,
  BottomAxisLabel,
  onGestureEnd,
  onGestureStart,
  onPointSelected,
  showFirstPointGuideLine = false,
  firstPointGuideLineColor,
  firstPointGuideLineOpacity = 1,
}: InteractiveLineChartProps): React.ReactElement => {
  const theme = useTheme();
  const isFocused = useIsFocused();
  const graphHeight = 200;
  const graphMarginTop = 10;
  const axisLabelPadding = 20;
  const axisRowHeight = 17;

  const [chartWidth, setChartWidth] = React.useState<number>();
  const [lineGraphLayout, setLineGraphLayout] = React.useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const firstPointGuideLineTranslateY = useSharedValue(0);
  const [firstPointGuideLineBaseTop, setFirstPointGuideLineBaseTop] =
    React.useState<number>();
  const resolvedChartWidth =
    typeof width === 'number' && width > 0 ? width : chartWidth;
  const resolvedChartWidthRef = React.useRef(resolvedChartWidth);
  const topAxisLabelRef = React.useRef(TopAxisLabel);
  const bottomAxisLabelRef = React.useRef(BottomAxisLabel);

  resolvedChartWidthRef.current = resolvedChartWidth;
  topAxisLabelRef.current = TopAxisLabel;
  bottomAxisLabelRef.current = BottomAxisLabel;

  /**
   * Gesture callbacks are re-created by callers whenever a point is selected
   * (e.g. `onGestureEnded` depends on `selectedPoint`). Route them through refs
   * so the graph element below stays referentially stable during a pan.
   */
  const onGestureStartRef = React.useRef(onGestureStart);
  const onGestureEndRef = React.useRef(onGestureEnd);
  const onPointSelectedRef = React.useRef(onPointSelected);

  onGestureStartRef.current = onGestureStart;
  onGestureEndRef.current = onGestureEnd;
  onPointSelectedRef.current = onPointSelected;

  const handleGestureStart = React.useCallback(() => {
    onGestureStartRef.current?.();
  }, []);
  const handleGestureEnd = React.useCallback(() => {
    onGestureEndRef.current?.();
  }, []);
  const handlePointSelected = React.useCallback((point: GraphPoint) => {
    onPointSelectedRef.current?.(point);
  }, []);

  const effectiveLineThickness =
    typeof lineThickness === 'number' ? lineThickness : theme.dark ? 2 : 4;

  const strokeScaleIsSharedValue = isNumberSharedValue(strokeScale);
  const sharedStrokeScale = strokeScaleIsSharedValue ? strokeScale : undefined;
  const sharedFirstPointGuideLineOpacity = isNumberSharedValue(
    firstPointGuideLineOpacity,
  )
    ? firstPointGuideLineOpacity
    : undefined;
  const firstPointGuideLineOpacityNumber =
    typeof firstPointGuideLineOpacity === 'number' &&
    Number.isFinite(firstPointGuideLineOpacity)
      ? firstPointGuideLineOpacity
      : 1;

  const strokeScaleNumber =
    typeof strokeScale === 'number' && Number.isFinite(strokeScale)
      ? strokeScale
      : 1;
  const safeStrokeScaleNumber = strokeScaleNumber > 0 ? strokeScaleNumber : 1;
  const lineThicknessCompensationExponent = strokeScaleIsSharedValue ? 0.9 : 1;

  /**
   * If an ancestor is scaling this chart view (e.g. during a collapse/expand
   * animation), compensate stroke widths so the chart line & dash pattern keep
   * a constant visual thickness.
   */
  const strokeScaleValue = useDerivedValue(() => {
    'worklet';

    // Support callers passing either a number or a Reanimated shared/derived value.
    const scale = sharedStrokeScale?.get() ?? strokeScaleNumber;
    return Number.isFinite(scale) ? scale : 1;
  });
  const firstPointGuideLineOpacityValue = useDerivedValue(() => {
    'worklet';

    const opacity =
      sharedFirstPointGuideLineOpacity?.get() ??
      firstPointGuideLineOpacityNumber;
    return Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1;
  });

  // IMPORTANT: react-native-graph's LineGraph is implemented as a composite
  // component that renders Skia primitives. Reanimated's `animatedProps`
  // cannot update its JS props without a React re-render.
  //
  // However, RN Skia *does* support Reanimated shared/derived values directly.
  // By passing a derived value as `lineThickness`, the underlying `<Path
  // strokeWidth={lineThickness} />` updates on the UI thread without forcing
  // React re-renders (i.e. no jank).
  const compensatedLineThickness = useDerivedValue(() => {
    'worklet';
    const scale = strokeScaleValue.get();
    // Guard against accidental 0/negative scales.
    const safeScale = scale > 0 ? scale : 1;
    return (
      effectiveLineThickness /
      Math.pow(safeScale, lineThicknessCompensationExponent)
    );
  });

  // Prefer a plain number when we don't need dynamic compensation. This keeps
  // behavior compatible with non-animated graph implementations.
  const lineThicknessForGraph: number | NumberSharedValue =
    strokeScaleIsSharedValue
      ? compensatedLineThickness
      : effectiveLineThickness /
        Math.pow(safeStrokeScaleNumber, lineThicknessCompensationExponent);
  const resolvedLineThicknessForGraph = animated
    ? lineThicknessForGraph
    : typeof lineThicknessForGraph === 'number' &&
        Number.isFinite(lineThicknessForGraph)
      ? lineThicknessForGraph
      : effectiveLineThickness;

  const firstPointGuideLineAnimatedProps =
    useAnimatedProps<SvgLineAnimatedProps>(() => {
      const scale = strokeScaleValue.get();
      const safeScale = scale > 0 ? scale : 1;

      return {
        // Keep the dash thickness constant under the parent scale.
        strokeWidth: 1 / safeScale,
        // Keep dash + gap lengths constant under the parent scale.
        strokeDasharray: [
          FIRST_POINT_GUIDE_LINE_DASH_LENGTH / safeScale,
          FIRST_POINT_GUIDE_LINE_GAP_LENGTH / safeScale,
        ],
      };
    });

  /**
   * THEME SWITCH BEHAVIOR (important)
   *
   * Requirements:
   *   - Theme changes must immediately update chart color + thickness.
   *   - Theme changes must not trigger any visible animation.
   *   - Timeframe switches (points changes) should continue to animate.
   *
   * Why theme updates can look "inconsistent":
   *   - `react-native-graph` renders via Skia. When the chart's screen is not
   *     focused (e.g. you're in Settings), React can still re-render props, but
   *     the underlying native/Skia view may be detached/frozen by navigation.
   *   - In those cases, the color update can be "lost" visually until *some*
   *     later event forces the graph to recompute/refresh (e.g. timeframe
   *     changes).
   *
   * Fix strategy:
   *   1) Keep path geometry stable across light/dark so thickness changes don't
   *      alter the computed path (avoids the visible "scale/morph").
   *   2) Force a cheap redraw by passing a new `points` array reference (same
   *      values) when:
   *        - the style signature changes (theme switch), and
   *        - the screen becomes focused again after a theme switch that
   *          happened while unfocused (so the redraw occurs while visible).
   */

  // Keep geometry stable across theme switches (AnimatedLineGraph defaults
  // verticalPadding to lineThickness). When the caller knows the minimum scale
  // the chart will animate down to, also reserve enough static headroom for the
  // thickest compensated stroke so the graph never clips at the top/bottom.
  const resolvedMinStrokeScale =
    typeof minStrokeScale === 'number' && minStrokeScale > 0
      ? Math.min(minStrokeScale, 1)
      : strokeScaleIsSharedValue
        ? 1
        : Math.min(safeStrokeScaleNumber, 1);

  const maxCompensatedLineThickness =
    effectiveLineThickness /
    Math.pow(resolvedMinStrokeScale, lineThicknessCompensationExponent);

  const stableVerticalPadding = Math.max(
    // max thickness used across themes (light: 4, dark: 2)
    4,
    typeof lineThickness === 'number' ? lineThickness : 0,
    Math.ceil(maxCompensatedLineThickness),
  );
  const stableHorizontalPadding = 0;

  // A compact signature of everything that should trigger a redraw when the
  // graph's visual style or path geometry changes.
  const styleSignature = `${color}|${gradientFillColors[0]}|${gradientFillColors[1]}|${effectiveLineThickness}|${stableVerticalPadding}`;

  /**
   * If the theme changes while this screen is NOT focused, we want to trigger a
   * redraw the moment it becomes focused again.
   */
  const lastFocusedStyleSignatureRef = React.useRef<string | null>(null);
  const [focusRefreshNonce, setFocusRefreshNonce] = React.useState(0);

  React.useEffect(() => {
    if (!isFocused) {
      return;
    }

    const prev = lastFocusedStyleSignatureRef.current;

    // Update the ref so it always represents the currently-focused signature.
    lastFocusedStyleSignatureRef.current = styleSignature;

    // If we are focused AND the signature differs from the last time we were
    // focused, a theme/style change happened while we were away. Force a redraw
    // now that we're visible again.
    if (prev != null && prev !== styleSignature) {
      setFocusRefreshNonce(n => n + 1);
    }
  }, [isFocused, styleSignature]);

  /**
   * In addition to focus changes, "reattaching" the view can happen without a
   * focus transition in some navigation setups. We treat the first layout after
   * a theme/style change as another opportunity to force a redraw.
   */
  const lastLayoutStyleSignatureRef = React.useRef<string | null>(null);
  const [layoutRefreshNonce, setLayoutRefreshNonce] = React.useState(0);

  const onChartLayout = React.useCallback(
    ({nativeEvent: {layout}}: LayoutChangeEvent) => {
      if (!(typeof width === 'number' && width > 0)) {
        const nextWidth = Math.round(layout.width);
        if (Number.isFinite(nextWidth) && nextWidth > 0) {
          setChartWidth(prev => (prev === nextWidth ? prev : nextWidth));
        }
      }

      const prev = lastLayoutStyleSignatureRef.current;
      lastLayoutStyleSignatureRef.current = styleSignature;

      if (prev != null && prev !== styleSignature) {
        setLayoutRefreshNonce(n => n + 1);
      }
    },
    [styleSignature, width],
  );

  // Force a new points array reference whenever either:
  //   - data changes (timeframe switch -> animation desired),
  //   - style changes (theme switch),
  //   - we regain focus after a theme switch (ensures redraw is visible),
  //   - layout happens after a theme switch (handles detach/reattach cases).
  const pointsForGraph = React.useMemo(
    () => points.slice(),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- extra deps are intentional cache-busters that force a new points reference to redraw after theme/focus/layout changes (see comment above)
    [points, styleSignature, focusRefreshNonce, layoutRefreshNonce],
  );
  const flatYRange = React.useMemo(
    () => getFlatYRange(pointsForGraph),
    [pointsForGraph],
  );
  const lineGraphRange = React.useMemo<{y: ChartYRange} | undefined>(
    () => (flatYRange ? {y: flatYRange} : undefined),
    [flatYRange],
  );
  const hasDrawablePoints = pointsForGraph.length >= 2;
  const ResolvedTopAxisLabel = React.useCallback<AxisLabelRenderer>(props => {
    const CurrentAxisLabel = topAxisLabelRef.current;
    if (!CurrentAxisLabel) {
      return null;
    }

    return (
      <CurrentAxisLabel
        {...(props as InteractiveLineChartAxisLabelProps)}
        width={resolvedChartWidthRef.current}
      />
    );
  }, []);
  const ResolvedBottomAxisLabel = React.useCallback<AxisLabelRenderer>(
    props => {
      const CurrentAxisLabel = bottomAxisLabelRef.current;
      if (!CurrentAxisLabel) {
        return null;
      }

      return (
        <CurrentAxisLabel
          {...(props as InteractiveLineChartAxisLabelProps)}
          width={resolvedChartWidthRef.current}
        />
      );
    },
    [],
  );

  const firstPointGuideLine = React.useMemo(() => {
    if (
      !showFirstPointGuideLine ||
      !pointsForGraph.length ||
      !lineGraphLayout
    ) {
      return null;
    }

    const valueRange = flatYRange || getFiniteYRange(pointsForGraph);
    if (!valueRange) {
      return null;
    }

    const firstPointValue = Number.isFinite(pointsForGraph[0]?.value)
      ? Number(pointsForGraph[0]?.value)
      : valueRange.min;
    const topAxisInset = TopAxisLabel ? axisLabelPadding + axisRowHeight : 0;
    const bottomAxisInset = BottomAxisLabel
      ? axisLabelPadding + axisRowHeight
      : 0;

    // Match react-native-graph's internal canvas sizing and Y transform.
    const canvasHeight = Math.max(
      0,
      lineGraphLayout.height - topAxisInset - bottomAxisInset,
    );
    const drawingHeight = Math.max(0, canvasHeight - stableVerticalPadding * 2);

    const yPositionInRange =
      valueRange.max === valueRange.min
        ? 0.5
        : (firstPointValue - valueRange.min) /
          (valueRange.max - valueRange.min);
    const yInRange = Math.floor(drawingHeight * yPositionInRange);
    const y = drawingHeight - yInRange + stableVerticalPadding;
    const top = lineGraphLayout.y + topAxisInset + y;

    return {
      left: lineGraphLayout.x + stableHorizontalPadding,
      width: Math.max(0, lineGraphLayout.width - stableHorizontalPadding),
      top,
      color: firstPointGuideLineColor ?? (theme.dark ? Slate : SlateDark),
    };
  }, [
    BottomAxisLabel,
    TopAxisLabel,
    axisLabelPadding,
    axisRowHeight,
    firstPointGuideLineColor,
    flatYRange,
    lineGraphLayout,
    pointsForGraph,
    showFirstPointGuideLine,
    stableHorizontalPadding,
    stableVerticalPadding,
    theme.dark,
  ]);

  const firstPointGuideLineTopTarget =
    firstPointGuideLine != null
      ? firstPointGuideLine.top - FIRST_POINT_GUIDE_LINE_SVG_HEIGHT / 2
      : null;

  const isPlaceholderVisible =
    placeholder != null && placeholder !== false && placeholder !== '';
  const graphOpacity = isPlaceholderVisible
    ? 0
    : isLoading
      ? hideLineWhileLoading
        ? 0
        : REFRESHING_LINE_OPACITY
      : 1;
  // Animated on the UI thread so dimming/restoring never re-renders the
  // memoised LineGraph element below.
  const lineOpacity = useSharedValue(graphOpacity);
  const lastGraphOpacityRef = React.useRef(graphOpacity);

  React.useEffect(() => {
    const previous = lastGraphOpacityRef.current;
    lastGraphOpacityRef.current = graphOpacity;
    if (previous === graphOpacity) {
      return;
    }
    cancelAnimation(lineOpacity);
    lineOpacity.set(
      withTiming(graphOpacity, {
        duration:
          graphOpacity < previous ? CHART_LINE_DIM_MS : CHART_LINE_REVEAL_MS,
        easing: Easing.out(Easing.cubic),
      }),
    );
  }, [graphOpacity, lineOpacity]);

  const lineLayerAnimatedStyle = useAnimatedStyle(() => ({
    opacity: lineOpacity.get(),
  }));

  // Keep the placeholder mounted while it fades out so the skeleton and the
  // first real line crossfade instead of cutting.
  const lastPlaceholderRef = React.useRef<React.ReactNode>(placeholder);
  if (isPlaceholderVisible) {
    lastPlaceholderRef.current = placeholder;
  }
  const [prevPlaceholderVisible, setPrevPlaceholderVisible] =
    React.useState(isPlaceholderVisible);
  const [isPlaceholderExiting, setIsPlaceholderExiting] = React.useState(false);
  if (prevPlaceholderVisible !== isPlaceholderVisible) {
    setPrevPlaceholderVisible(isPlaceholderVisible);
    setIsPlaceholderExiting(!isPlaceholderVisible);
  }
  const placeholderOpacity = useSharedValue(1);

  React.useEffect(() => {
    cancelAnimation(placeholderOpacity);
    if (!isPlaceholderExiting) {
      placeholderOpacity.value = 1;
      return;
    }
    placeholderOpacity.value = withTiming(
      0,
      {duration: CHART_LINE_REVEAL_MS, easing: Easing.out(Easing.cubic)},
      finished => {
        if (finished) {
          runOnJS(setIsPlaceholderExiting)(false);
        }
      },
    );
    return () => {
      cancelAnimation(placeholderOpacity);
    };
  }, [isPlaceholderExiting, placeholderOpacity]);

  const placeholderLayerAnimatedStyle = useAnimatedStyle(() => ({
    opacity: placeholderOpacity.value,
  }));
  const renderedPlaceholder = isPlaceholderVisible
    ? placeholder
    : isPlaceholderExiting
      ? lastPlaceholderRef.current
      : null;

  const firstPointGuideLineAnimatedStyle = useAnimatedStyle(() => ({
    opacity: lineOpacity.get() * firstPointGuideLineOpacityValue.get(),
    transform: [{translateY: firstPointGuideLineTranslateY.get()}],
  }));

  React.useLayoutEffect(() => {
    if (firstPointGuideLineTopTarget == null) {
      setFirstPointGuideLineBaseTop(undefined);
      firstPointGuideLineTranslateY.set(0);
      return;
    }

    if (firstPointGuideLineBaseTop == null) {
      setFirstPointGuideLineBaseTop(firstPointGuideLineTopTarget);
      firstPointGuideLineTranslateY.set(0);
      return;
    }

    const nextTranslateY =
      firstPointGuideLineTopTarget - firstPointGuideLineBaseTop;

    if (firstPointGuideLineTranslateY.get() === nextTranslateY) {
      return;
    }

    firstPointGuideLineTranslateY.set(
      withTiming(nextTranslateY, {
        duration: 260,
        easing: Easing.out(Easing.cubic),
      }),
    );
  }, [
    firstPointGuideLineBaseTop,
    firstPointGuideLineTopTarget,
    firstPointGuideLineTranslateY,
  ]);

  const shouldRenderFirstPointGuideLine =
    firstPointGuideLine != null &&
    firstPointGuideLineBaseTop != null &&
    firstPointGuideLineTopTarget != null &&
    graphOpacity > 0;

  const [gradientFillStart, gradientFillEnd] = gradientFillColors;

  // Keep this element exactly the same across renders when nothing real
  // changed. Redrawing this chart briefly locks something the screen also
  // needs to respond to your finger — doing that on every point selected
  // while dragging is what froze the app ("app not responding") before
  // this fix. Change a prop below carelessly and it breaks silently.
  const lineGraph = React.useMemo(
    () =>
      hasDrawablePoints ? (
        <LineGraph
          testID="interactive-line-chart-graph"
          points={pointsForGraph}
          animated={animated}
          range={lineGraphRange}
          // The animated graph can consume a Reanimated derived value here.
          // The static graph computes JS path geometry from this prop, so it
          // receives a plain number via resolvedLineThicknessForGraph.
          lineThickness={resolvedLineThicknessForGraph as unknown as number}
          // Keep geometry stable across theme switches.
          verticalPadding={stableVerticalPadding}
          horizontalPadding={stableHorizontalPadding}
          panGestureDelay={panGestureDelay}
          enablePanGesture={enablePanGesture}
          color={color}
          gradientFillColors={[gradientFillStart, gradientFillEnd]}
          TopAxisLabel={TopAxisLabel ? ResolvedTopAxisLabel : undefined}
          BottomAxisLabel={
            BottomAxisLabel ? ResolvedBottomAxisLabel : undefined
          }
          SelectionDot={SelectionDot}
          onGestureStart={handleGestureStart}
          onGestureEnd={handleGestureEnd}
          onPointSelected={handlePointSelected}
          onLayout={({nativeEvent: {layout}}) => {
            const next = {
              x: layout.x,
              y: layout.y,
              width: layout.width,
              height: layout.height,
            };
            setLineGraphLayout(prev =>
              prev &&
              prev.x === next.x &&
              prev.y === next.y &&
              prev.width === next.width &&
              prev.height === next.height
                ? prev
                : next,
            );
          }}
          style={{
            width: resolvedChartWidth ?? '100%',
            height: graphHeight,
            marginTop: graphMarginTop,
          }}
        />
      ) : null,
    [
      ResolvedBottomAxisLabel,
      ResolvedTopAxisLabel,
      SelectionDot,
      TopAxisLabel,
      BottomAxisLabel,
      animated,
      color,
      enablePanGesture,
      gradientFillStart,
      gradientFillEnd,
      graphHeight,
      graphMarginTop,
      handleGestureEnd,
      handleGestureStart,
      handlePointSelected,
      hasDrawablePoints,
      lineGraphRange,
      panGestureDelay,
      pointsForGraph,
      resolvedChartWidth,
      resolvedLineThicknessForGraph,
      stableHorizontalPadding,
      stableVerticalPadding,
    ],
  );

  const chartInner = (
    <View
      style={styles.chartInner}
      testID="interactive-line-chart-inner"
      onLayout={onChartLayout}>
      <Reanimated.View
        style={[styles.lineLayer, lineLayerAnimatedStyle]}
        pointerEvents={isLoading || isPlaceholderVisible ? 'none' : 'auto'}>
        {lineGraph}
      </Reanimated.View>
      {shouldRenderFirstPointGuideLine ? (
        <Reanimated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              left: firstPointGuideLine.left,
              top:
                firstPointGuideLineBaseTop ?? firstPointGuideLineTopTarget ?? 0,
              width: firstPointGuideLine.width,
              height: FIRST_POINT_GUIDE_LINE_SVG_HEIGHT,
            },
            firstPointGuideLineAnimatedStyle,
          ]}>
          <Svg
            width={firstPointGuideLine.width}
            height={FIRST_POINT_GUIDE_LINE_SVG_HEIGHT}>
            <AnimatedSvgLine
              animatedProps={firstPointGuideLineAnimatedProps}
              x1={0}
              y1={FIRST_POINT_GUIDE_LINE_SVG_HEIGHT / 2}
              x2={firstPointGuideLine.width}
              y2={FIRST_POINT_GUIDE_LINE_SVG_HEIGHT / 2}
              stroke={firstPointGuideLine.color}
              strokeLinecap="butt"
            />
          </Svg>
        </Reanimated.View>
      ) : null}
      {renderedPlaceholder ? (
        <Reanimated.View
          style={[styles.placeholderLayer, placeholderLayerAnimatedStyle]}
          pointerEvents={isPlaceholderVisible ? 'box-none' : 'none'}
          testID="interactive-line-chart-placeholder">
          {renderedPlaceholder}
        </Reanimated.View>
      ) : null}
    </View>
  );

  return <View style={styles.chartContainer}>{chartInner}</View>;
};

export default InteractiveLineChart;
