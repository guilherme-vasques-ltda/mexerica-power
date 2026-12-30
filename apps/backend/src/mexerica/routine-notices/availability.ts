import { config } from '@/config'
import { isEmailConfigured } from '@/lib/email'

export const routineEmailAvailable = () =>
  config.mexericaRoutineEmails && isEmailConfigured() && !config.email.devLogOtp
