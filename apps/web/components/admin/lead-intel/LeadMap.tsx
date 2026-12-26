"use client";

import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { LEAD_BANDS, LEAD_BAND_KEYS, type LeadBand } from "@barbercue/shared";
import { MAP_TILE_ATTRIBUTION, MAP_TILE_URL } from "../../../lib/dashboard-flags";
import s from "./lead-intel.module.css";

export interface LeadPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  band: LeadBand;
  score: number;
  fit: number;
  locality: string | null;
}
const COLOR: Record<LeadBand, string> = { VERY_HOT: "#c62828", HOT: "#ef6c00", WARM: "#d4a106", COLD: "#1e88e5", LOW: "#607d8b" };

export function LeadMap({ points, onSelect }: { points: LeadPoint[]; onSelect: (id: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const lib = useRef<typeof import("leaflet") | null>(null);
  const select = useRef(onSelect);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    select.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((mod) => {
      if (cancelled || !el.current || map.current) return;
      lib.current = mod;
      // Canvas keeps a few thousand points smooth.
      map.current = mod.map(el.current, { preferCanvas: true, scrollWheelZoom: false }).setView([28.55, 77.42], 10);
      mod.tileLayer(MAP_TILE_URL, { attribution: MAP_TILE_ATTRIBUTION, maxZoom: 18 }).addTo(map.current);
      layer.current = mod.layerGroup().addTo(map.current);
      setReady(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const mod = lib.current;
    if (!ready || !mod || !layer.current || !map.current) return;
    layer.current.clearLayers();
    for (const p of points) {
      // The name comes from outside listings, so it goes in as text, never as HTML.
      const label = document.createElement("span");
      label.textContent = `${p.name}${p.locality ? `, ${p.locality}` : ""}: score ${p.score}`;
      mod.circleMarker([p.lat, p.lng], { radius: 6, weight: 1, color: "#fff", fillColor: COLOR[p.band], fillOpacity: 0.9 }).bindTooltip(label).on("click", () => select.current(p.id)).addTo(layer.current);
    }
    map.current.invalidateSize();
    if (points.length) map.current.fitBounds(mod.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number])).pad(0.1), { maxZoom: 14 });
  }, [points, ready]);

  return (
    <>
      <div className={s.legend} aria-hidden="true">
        {LEAD_BAND_KEYS.map((b) => (
          <span key={b}><i className={s.dot} style={{ background: COLOR[b] }} />{LEAD_BANDS[b]}</span>
        ))}
      </div>
      <div ref={el} className={s.map} role="region" aria-label="Map of leads. The same leads are in the table." />
    </>
  );
}
