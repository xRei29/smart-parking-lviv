import { useMapState } from "../map/MapProvider";
import { MapView } from "../map/MapView";
import { InspectorPage } from "../staff/InspectorPage";

/**
 * `/inspector`: the plate check in a panel on the left and a map that fills the rest of the
 * screen on the right. The sizes come from the screen (percent, flex), not from the text size,
 * so a larger or smaller text does not break the layout. On a phone the map is on top.
 */
export function InspectorScreen() {
  const map = useMapState();
  return (
    <div className="flex min-h-full flex-col lg:h-full lg:flex-row">
      <section className="order-2 p-4 sm:p-6 lg:order-1 lg:w-[30%] lg:max-w-[30rem] lg:min-w-[20rem] lg:shrink-0 lg:overflow-y-auto lg:border-r lg:border-line">
        <InspectorPage site={map.selected} />
      </section>
      <div className="order-1 h-[46dvh] shrink-0 p-3 sm:p-4 lg:order-2 lg:h-auto lg:flex-1 lg:pl-2">
        <div className="relative h-full overflow-hidden rounded-card border border-line shadow-card">
          <MapView
            colorMode={map.colorMode}
            selected={map.selected}
            onSelect={map.select}
            onStatus={map.setStatus}
            stops={[]}
            plan={null}
            picking={false}
            onPickPoint={() => {}}
            onStopMove={() => {}}
            focus={map.focus}
            fit={null}
          />
        </div>
      </div>
    </div>
  );
}
