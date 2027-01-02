import { LinearMark } from '../../components/LinearMark'
import { LogoFrame } from '../connector-accounts/LogoFrame'

/** Linear's mark in the neutral square every account page uses. */
export function LinearLogo({ size }: { size: number }) {
  return (
    <LogoFrame size={size}>
      {(inner) => (
        <span role="img" aria-label="Linear" className="inline-flex text-main">
          <LinearMark size={inner} />
        </span>
      )}
    </LogoFrame>
  )
}
