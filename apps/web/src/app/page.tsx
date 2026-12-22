import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Answers } from "@/components/landing/answers";
import { Bags } from "@/components/landing/bags";
import { ClockScene } from "@/components/landing/clock-scene";
import { Facts } from "@/components/landing/facts";
import { FeesScene } from "@/components/landing/fees-scene";
import { Hero } from "@/components/landing/hero";
import { Rail } from "@/components/landing/rail";
import { Remix } from "@/components/landing/remix";
import { Scenes } from "@/components/landing/scenes";
import { Story } from "@/components/landing/story";

export const metadata: Metadata = {
  title: { absolute: "MEEMS: hold to zero, split the pot" },
  description:
    "Launch a Solana meemcoin with a deadline. Every buy feeds the pot. Whoever still holds at zero splits it.",
};

export default function HomePage(): ReactNode {
  return (
    <Scenes>
      <Hero />
      <Rail />
      <Story />
      <ClockScene />
      <Remix />
      <FeesScene />
      <Bags />
      <Facts />
      <Answers />
    </Scenes>
  );
}
