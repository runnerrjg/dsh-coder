/**
 * Ambient declarations for the platform modules the dsh Web client seeds for
 * every plugin bundle.
 *
 * This package builds outside the host workspace, so it has no project
 * reference to the shipped declarations; the runtime module still arrives
 * through the loader's `require`. Only the surface this plugin uses is
 * declared, and every member mirrors the shipped package.
 */
declare module '@deepseek-ai/dsh-client-ui-primitives' {
  import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'

  /** Visual family, each backed by its `--dsw-alias-button-*` token family. */
  export type ButtonVariant = 'primary' | 'ghost' | 'outline' | 'toolbar'

  /** Native button attributes plus the product's size and variant seats. */
  export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: ButtonVariant
    size?: 'md' | 'sm'
    icon?: ReactNode
    className?: string | undefined
    children?: ReactNode
  }

  /** Token-styled button atom. */
  export const Button: (props: ButtonProps & { ref?: Ref<HTMLButtonElement> }) => ReactNode

  /** Side a tooltip prefers. */
  export type TooltipSide = 'top' | 'right' | 'bottom' | 'left'

  /** Owner share of one tooltip. */
  export interface TooltipProps {
    label: ReactNode
    side?: TooltipSide
    delayMs?: number
    children?: ReactNode
  }

  /** Hover/focus tooltip wrapper. */
  export const Tooltip: (props: TooltipProps) => ReactNode
}
