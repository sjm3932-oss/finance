import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: "var(--ink)",
        muted: "var(--muted)",
        line: "var(--line)",
        canvas: "var(--canvas)",
        surface: {
          DEFAULT: "var(--surface)",
          subtle: "var(--surface-subtle)",
        },
        brand: {
          DEFAULT: "var(--brand)",
          dark: "var(--brand-dark)",
          soft: "var(--brand-soft)",
        },
        up: {
          DEFAULT: "var(--up)",
          soft: "var(--up-soft)",
        },
        down: {
          DEFAULT: "var(--down)",
          soft: "var(--down-soft)",
        },
        warn: {
          DEFAULT: "var(--warn)",
          soft: "var(--warn-soft)",
          line: "var(--warn-line)",
        },
        owner: {
          joint: "var(--owner-joint)",
          "joint-soft": "var(--owner-joint-soft)",
          mine: "var(--owner-mine)",
          "mine-soft": "var(--owner-mine-soft)",
          spouse: "var(--owner-spouse)",
          "spouse-soft": "var(--owner-spouse-soft)",
        },
      },
      fontFamily: {
        sans: [
          "Pretendard",
          "Noto Sans KR",
          "Apple SD Gothic Neo",
          "sans-serif",
        ],
      },
      boxShadow: {
        soft: "var(--shadow-soft)",
        float: "var(--shadow-float)",
      },
    },
  },
  plugins: [],
};

export default config;
