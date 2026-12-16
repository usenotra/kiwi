import type {
  FrameAutoLayout,
  StackChildOptions,
  Transform,
} from "./scene.js";

export interface FlexItemInfo {
  absolute: boolean;
  grow: number;
  alignSelf: string;
}

export interface LayoutItemFields {
  flexItem?: FlexItemInfo;
  stackChild?: StackChildOptions;
}

export interface LayoutBox {
  x: number;
  y: number;
  width: number;
  height: number;
  transform?: Transform;
  flexItem?: FlexItemInfo;
  kind: string;
}

export interface FlexLine {
  items: number[];
  crossStart: number;
  crossSize: number;
}

export interface InferredAutoLayout {
  layout: FrameAutoLayout;
  children: Map<number, StackChildOptions>;
  order?: number[];
}
