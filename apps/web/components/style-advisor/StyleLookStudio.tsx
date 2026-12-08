"use client";

import { useState } from "react";
import { BringBackLook, GoogleLookMaker, type LookPreset } from "./GoogleLookMaker";
import { StyleCatalog } from "./StyleCatalog";

/** Google look maker + bring-back + Style Gallery, sharing the look picked in the gallery. */
export function StyleLookStudio() {
  const [preset, setPreset] = useState<LookPreset | null>(null);
  return (
    <>
      <GoogleLookMaker preset={preset} />
      <BringBackLook />
      <StyleCatalog onTry={(s) => setPreset({ style: s.name, kind: s.kind, at: Date.now() })} />
    </>
  );
}
