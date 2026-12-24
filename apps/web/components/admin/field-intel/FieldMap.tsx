"use client";

import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { MAP_TILE_ATTRIBUTION, MAP_TILE_URL } from "../../../lib/dashboard-flags";
import s from "../visitor-intel/vi.module.css";
import f from "./fi.module.css";

export interface MapMark {
  key: string;
  lat: number;
  lng: number;
  color: string;
  /** Plain text, shown on hover or tap. */
  label: string;
  radius?: number;
  /** Radius of the GPS uncertainty circle, in metres. */
  accuracy?: number | null;
  square?: boolean;
}
export interface MapLine {
  points: Array<[number, number]>;
  color: string;
  weight?: number;
  opacity?: number;
}

/** Shop and employee names are typed by people, so they are always added as text, never as HTML. */
function plain(text: string): HTMLElement {
  const el = document.createElement("span");
  el.textContent = text;
  return el;
}

/** People, visits and routes on the map the rest of FastQue uses (Leaflet with OpenStreetMap). `fitKey`: zoom to everything when it changes. */
export function FieldMap({ marks, lines = [], fitKey, label, onSelect }: { marks: MapMark[]; lines?: MapLine[]; fitKey: string; label: string; onSelect?: (key: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const lib = useRef<typeof import("leaflet") | null>(null);
  const fitted = useRef<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let resize: ResizeObserver | null = null;
    void import("leaflet").then((L) => {
      if (cancelled || !el.current || map.current) return;
      lib.current = L;
      const m = L.map(el.current, { scrollWheelZoom: false }).setView([22.5, 79], 4);
      L.tileLayer(MAP_TILE_URL, { attribution: MAP_TILE_ATTRIBUTION, maxZoom: 19 }).addTo(m);
      layer.current = L.layerGroup().addTo(m);
      map.current = m;
      resize = new ResizeObserver(() => m.invalidateSize());
      resize.observe(el.current);
      setReady(true);
    });
    return () => {
      cancelled = true;
      resize?.disconnect();
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const L = lib.current;
    const m = map.current;
    const group = layer.current;
    if (!ready || !L || !m || !group) return;
    group.clearLayers();
    for (const line of lines) if (line.points.length > 1) L.polyline(line.points, { color: line.color, weight: line.weight ?? 4, opacity: line.opacity ?? 0.9 }).addTo(group);
    for (const p of marks) {
      if (p.accuracy) L.circle([p.lat, p.lng], { radius: Math.min(p.accuracy, 2000), color: p.color, weight: 1, opacity: 0.4, fillOpacity: 0.08, interactive: false }).addTo(group);
      const mark = p.square
        ? L.marker([p.lat, p.lng], { title: p.label, icon: L.divIcon({ className: f.visitPin, iconSize: [18, 18] }) })
        : L.circleMarker([p.lat, p.lng], { radius: p.radius ?? 9, color: "#ffffff", weight: 2, fillColor: p.color, fillOpacity: 1 });
      mark.bindTooltip(plain(p.label)).on("click", () => onSelect?.(p.key)).addTo(group);
    }
    if (fitted.current !== fitKey) {
      const all = [...marks.map((p) => [p.lat, p.lng] as [number, number]), ...lines.flatMap((l) => l.points)];
      if (all.length) {
        m.invalidateSize();
        m.fitBounds(L.latLngBounds(all).pad(0.2), { maxZoom: 15 });
        fitted.current = fitKey;
      }
    }
  }, [marks, lines, fitKey, ready, onSelect]);

  return <div ref={el} className={`${s.map} ${f.map}`} role="region" aria-label={label} />;
}
