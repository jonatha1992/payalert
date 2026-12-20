import Image from "next/image";

export default function MadeBy() {
  return (
    <a
      href="https://tecnofusion.dev"
      target="_blank"
      rel="noopener"
      className="inline-flex min-h-[40px] items-center gap-2 text-xs text-gray-600 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 dark:text-gray-400"
    >
      Hecho por
      <Image src="/tecnofusion.svg" alt="TecnoFusion" width={20} height={20} loading="lazy" />
    </a>
  );
}
