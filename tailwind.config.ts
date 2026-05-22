import type { Config } from "tailwindcss"
import tailwindcssAnimate from "tailwindcss-animate"

export default {
  darkMode: "class",
  content: [
    "./src/**/*.{js,ts,jsx,tsx,html}",
    "./index.html",
  ],
  theme: {
  	extend: {
  		fontFamily: {
  			sans: [
  				'Inter',
  				'-apple-system',
  				'BlinkMacSystemFont',
  				'Segoe UI',
  				'sans-serif'
  			],
  			mono: [
  				'JetBrains Mono',
  				'SF Mono',
  				'Consolas',
  				'monospace'
  			]
  		},
  		colors: {
  			background: 'oklch(var(--background) / <alpha-value>)',
  			foreground: 'oklch(var(--foreground) / <alpha-value>)',
  			card: {
  				DEFAULT: 'oklch(var(--card) / <alpha-value>)',
  				foreground: 'oklch(var(--card-foreground) / <alpha-value>)'
  			},
  			popover: {
  				DEFAULT: 'oklch(var(--popover) / <alpha-value>)',
  				foreground: 'oklch(var(--popover-foreground) / <alpha-value>)'
  			},
  			primary: {
  				DEFAULT: 'oklch(var(--primary) / <alpha-value>)',
  				foreground: 'oklch(var(--primary-foreground) / <alpha-value>)'
  			},
  			secondary: {
  				DEFAULT: 'oklch(var(--secondary) / <alpha-value>)',
  				foreground: 'oklch(var(--secondary-foreground) / <alpha-value>)'
  			},
  			muted: {
  				DEFAULT: 'oklch(var(--muted) / <alpha-value>)',
  				foreground: 'oklch(var(--muted-foreground) / <alpha-value>)'
  			},
  			accent: {
  				DEFAULT: 'oklch(var(--accent) / <alpha-value>)',
  				foreground: 'oklch(var(--accent-foreground) / <alpha-value>)'
  			},
  			destructive: {
  				DEFAULT: 'oklch(var(--destructive) / <alpha-value>)',
  				foreground: 'oklch(var(--destructive-foreground) / <alpha-value>)'
  			},
  			border: 'oklch(var(--border) / <alpha-value>)',
  			input: 'oklch(var(--input) / <alpha-value>)',
  			ring: 'oklch(var(--ring) / <alpha-value>)',
  			sidebar: {
  				DEFAULT: 'oklch(var(--sidebar) / <alpha-value>)',
  				foreground: 'oklch(var(--sidebar-foreground) / <alpha-value>)',
  				primary: 'oklch(var(--sidebar-primary) / <alpha-value>)',
  				'primary-foreground': 'oklch(var(--sidebar-primary-foreground) / <alpha-value>)',
  				accent: 'oklch(var(--sidebar-accent) / <alpha-value>)',
  				'accent-foreground': 'oklch(var(--sidebar-accent-foreground) / <alpha-value>)',
  				border: 'oklch(var(--sidebar-border) / <alpha-value>)',
  				ring: 'oklch(var(--sidebar-ring) / <alpha-value>)'
  			},
  			chart: {
  				'1': 'oklch(var(--chart-1) / <alpha-value>)',
  				'2': 'oklch(var(--chart-2) / <alpha-value>)',
  				'3': 'oklch(var(--chart-3) / <alpha-value>)',
  				'4': 'oklch(var(--chart-4) / <alpha-value>)',
  				'5': 'oklch(var(--chart-5) / <alpha-value>)'
  			},
  			status: {
  				recording: 'oklch(var(--status-recording) / <alpha-value>)',
  				paused: 'oklch(var(--status-paused) / <alpha-value>)',
  				syncing: 'oklch(var(--status-syncing) / <alpha-value>)',
  				error: 'oklch(var(--status-error) / <alpha-value>)'
  			}
  		},
  		borderRadius: {
  			lg: 'var(--radius)',
  			md: 'calc(var(--radius) - 2px)',
  			sm: 'calc(var(--radius) - 4px)',
  			xl: 'calc(var(--radius) + 4px)'
  		},
  		spacing: {
  			'1': '4px',
  			'2': '8px',
  			'3': '12px',
  			'4': '16px',
  			'5': '24px',
  			'6': '32px',
  			'8': '48px',
  			'10': '64px'
  		},
  		fontSize: {
  			display: [
  				'32px',
  				{
  					lineHeight: '40px',
  					letterSpacing: '-0.02em',
  					fontWeight: '600'
  				}
  			],
  			h1: [
  				'24px',
  				{
  					lineHeight: '32px',
  					letterSpacing: '-0.01em',
  					fontWeight: '600'
  				}
  			],
  			h2: [
  				'18px',
  				{
  					lineHeight: '28px',
  					letterSpacing: '-0.01em',
  					fontWeight: '500'
  				}
  			],
  			body: [
  				'14px',
  				{
  					lineHeight: '22px',
  					letterSpacing: '0',
  					fontWeight: '400'
  				}
  			],
  			'body-sm': [
  				'13px',
  				{
  					lineHeight: '20px',
  					letterSpacing: '0',
  					fontWeight: '400'
  				}
  			],
  			caption: [
  				'12px',
  				{
  					lineHeight: '16px',
  					letterSpacing: '0.01em',
  					fontWeight: '500'
  				}
  			],
  			mono: [
  				'13px',
  				{
  					lineHeight: '20px',
  					letterSpacing: '0',
  					fontWeight: '400'
  				}
  			]
  		},
  		boxShadow: {
  			sm: '0 1px 2px rgba(0, 0, 0, 0.3)',
  			md: '0 4px 12px rgba(0, 0, 0, 0.4)',
  			lg: '0 8px 24px rgba(0, 0, 0, 0.5)',
  			glow: '0 0 20px rgba(0, 200, 220, 0.15)'
  		},
  		keyframes: {
  			'pulse-recording': {
  				'0%, 100%': {
  					opacity: '1'
  				},
  				'50%': {
  					opacity: '0.5'
  				}
  			},
  			'fade-in': {
  				'0%': {
  					opacity: '0'
  				},
  				'100%': {
  					opacity: '1'
  				}
  			},
  			'slide-up': {
  				'0%': {
  					opacity: '0',
  					transform: 'translateY(8px)'
  				},
  				'100%': {
  					opacity: '1',
  					transform: 'translateY(0)'
  				}
  			},
  			'scale-in': {
  				'0%': {
  					opacity: '0',
  					transform: 'scale(0.96)'
  				},
  				'100%': {
  					opacity: '1',
  					transform: 'scale(1)'
  				}
  			}
  		},
  		animation: {
  			'pulse-recording': 'pulse-recording 2s ease-in-out infinite',
  			'fade-in': 'fade-in 0.2s ease-in-out',
  			'slide-up': 'slide-up 0.2s ease-out',
  			'scale-in': 'scale-in 0.15s ease-out'
  		}
  	}
  },
  plugins: [tailwindcssAnimate],
} satisfies Config
