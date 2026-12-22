"use client";

import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import type { Draft } from "@/components/launch/types";
import {
  CARD_BACKS,
  CARD_FONTS,
  CARD_LAYOUTS,
  type CardStyle,
  DEFAULT_CARD,
  drawPost,
} from "@/lib/post-card";

type Card = NonNullable<Draft["card"]>;

/** Font, texture and placement for a post that was only words. Each pick redraws the picture. */
export function CardStyler({
  card,
  disabled,
  onDrawn,
}: {
  readonly card: Card;
  readonly disabled: boolean;
  readonly onDrawn: (file: File) => void;
}): ReactNode {
  const [style, setStyle] = useState<CardStyle>(DEFAULT_CARD);
  const request = useRef(0);
  const draw = useMutation({
    mutationFn: (input: { readonly style: CardStyle; readonly id: number }) =>
      drawPost(card.meem, input.style, card.author),
    onSuccess: (file, input) => {
      if (input.id === request.current) {
        onDrawn(file);
      }
    },
  });
  const pick = (next: CardStyle): void => {
    const id = request.current + 1;
    request.current = id;
    setStyle(next);
    draw.mutate({ style: next, id });
  };
  return (
    <fieldset
      className="card-styler"
      disabled={disabled || draw.isPending}
    >
      <legend>Card style</legend>
      <fieldset className="card-styler-row">
        <legend className="sr-only">Typeface</legend>
        {CARD_FONTS.map((font) => (
          <button
            key={font.id}
            type="button"
            aria-pressed={style.font === font.id}
            className="card-chip"
            style={{ fontFamily: font.family ?? undefined, fontWeight: font.weight }}
            onClick={() => pick({ ...style, font: font.id })}
          >
            {font.label}
          </button>
        ))}
      </fieldset>
      <fieldset className="card-styler-row">
        <legend className="sr-only">Background texture</legend>
        {CARD_BACKS.map((back) => (
          <button
            key={back.id}
            type="button"
            aria-pressed={style.back === back.id}
            aria-label={back.label}
            title={back.label}
            data-texture={back.texture}
            className="card-swatch"
            style={{ background: `linear-gradient(135deg, ${back.stops[0]}, ${back.stops[1]})` }}
            onClick={() => pick({ ...style, back: back.id })}
          />
        ))}
      </fieldset>
      <fieldset className="card-styler-row">
        <legend className="sr-only">Text placement</legend>
        {CARD_LAYOUTS.map((layout) => (
          <button
            key={layout.id}
            type="button"
            aria-pressed={style.layout === layout.id}
            className="card-chip card-chip-layout"
            onClick={() => pick({ ...style, layout: layout.id })}
          >
            {layout.label}
          </button>
        ))}
      </fieldset>
      {draw.isError && <p data-bad="true">That style did not draw. Try another.</p>}
    </fieldset>
  );
}
