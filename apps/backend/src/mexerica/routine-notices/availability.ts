import { config } from '@/config'
import { isEmailConfigured } from '@/lib/email'

export const routineEmailAvailable = () => isEmailConfigured() && !config.email.devLogOtp
