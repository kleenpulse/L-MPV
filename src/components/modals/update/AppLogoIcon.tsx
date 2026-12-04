import React from "react";

interface AppLogoIconProps {
  size?: number;
  color?: string;
  className?: string;
}

/**
 * The Aura mark in one colour: the letter A, with the play shape where its
 * bar would be. Same geometry as brand/aura-mark-mono.svg, cropped to the mark.
 */
export const AppLogoIcon: React.FC<AppLogoIconProps> = React.memo(({
  size = 22,
  color = "#ffffff",
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="192 196 640 640"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    style={{ display: "block", flexShrink: 0 }}
    aria-hidden="true"
  >
    <path
      d="M306 770 L512 262 L718 770"
      stroke={color}
      strokeWidth={112}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M582 676 L468 610.18 L468 741.82 Z"
      fill={color}
      stroke={color}
      strokeWidth={34}
      strokeLinejoin="round"
    />
  </svg>
));

AppLogoIcon.displayName = "AppLogoIcon";
