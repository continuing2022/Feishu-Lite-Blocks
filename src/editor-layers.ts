import { Direction, ViewPlugin } from "@codemirror/view";

// CodeMirror measures from the scroller's outer edge. Its absolutely positioned
// layers start inside the reserved scrollbar gutter, unlike native selection.
export const alignEditorLayers = ViewPlugin.define(view => {
  const scroller = view.scrollDOM;
  const property = "--feishu-layer-offset";
  const measure = {
    read() {
      return view.textDirection === Direction.RTL
        ? scroller.offsetWidth - scroller.clientWidth - scroller.clientLeft
        : -scroller.clientLeft;
    },
    write(offset: number) {
      scroller.style.setProperty(property, offset + "px");
    },
  };
  const observer = new ResizeObserver(() => view.requestMeasure(measure));
  observer.observe(scroller);
  view.requestMeasure(measure);
  return {
    destroy() {
      observer.disconnect();
      scroller.style.removeProperty(property);
    },
  };
});
