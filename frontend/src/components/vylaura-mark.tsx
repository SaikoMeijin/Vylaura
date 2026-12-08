/**
 * The Vylaura mark: three faceted gold blades converging to a point.
 *
 * Drawn as SVG rather than shipped as a PNG so it stays sharp at any size,
 * needs no network request, and keeps the gold consistent with the rest of the
 * palette.
 *
 * Each blade is a quadrilateral - tip, two shoulder points, base - split down
 * its long axis into a lit and a shadowed face. That split is what reads as
 * "faceted metal" rather than a flat silhouette, and it is why the two halves
 * of every blade use different gradients.
 *
 * This is the PRODUCT mark and belongs on the sign-in screen. Inside the app
 * the client's own brand takes over.
 */
// export function VylauraMark({ className = "h-14 w-14" }: { className?: string }) {
//   return (
//     <svg
//       viewBox="0 0 100 100"
//       fill="none"
//       className={className}
//       role="img"
//       aria-label="Vylaura"
//     >
//       <defs>
//         <linearGradient id="vy-lit" x1="0.1" y1="0" x2="0.6" y2="1">
//           <stop offset="0%" stopColor="#F8E6AC" />
//           <stop offset="45%" stopColor="#DCB74E" />
//           <stop offset="100%" stopColor="#B08C2E" />
//         </linearGradient>
//         <linearGradient id="vy-shade" x1="0.7" y1="0" x2="0.2" y2="1">
//           <stop offset="0%" stopColor="#C79B34" />
//           <stop offset="55%" stopColor="#96731F" />
//           <stop offset="100%" stopColor="#634C14" />
//         </linearGradient>
//       </defs>

//       {/* Left blade - tip top-left, converging to the shared base point. */}
//       <path d="M11 20 L19 45 L47 97 Z" fill="url(#vy-lit)" />
//       <path d="M11 20 L47 97 L31 41 Z" fill="url(#vy-shade)" />

//       {/* Right blade, mirrored so the light falls from the same side. */}
//       <path d="M89 20 L81 45 L53 97 Z" fill="url(#vy-shade)" />
//       <path d="M89 20 L53 97 L69 41 Z" fill="url(#vy-lit)" />

//       {/* Centre blade, tallest, with the notch that gives it its arrowhead. */}
//       <path d="M50 3 L42 33 L50 97 Z" fill="url(#vy-lit)" />
//       <path d="M50 3 L50 97 L58 33 Z" fill="url(#vy-shade)" />
//       <path d="M42 62 L50 72 L58 62 L50 78 Z" fill="#7A5E1A" opacity="0.75" />
//     </svg>
//   );
// }



import Image from "next/image";

export function VylauraMark({ className = "h-14 w-14" }: { className?: string }) {
  return (
    <Image
      src="/vylaura-logo.png"
      alt="Vylaura"
      width={56}
      height={56}
      className={className}
    />
  );
}