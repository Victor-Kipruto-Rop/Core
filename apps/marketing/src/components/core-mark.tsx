import Image from "next/image";
import { BRAND } from "@/lib/site";

export function CoreWordmark() {
  return (
    <Image
      alt={BRAND.name}
      className="brand-wordmark"
      height={40}
      src="/branding/core-wordmark-black.svg"
      width={95}
    />
  );
}
