import { t } from '../../i18n'

import { CATEGORY_CHOICES, categoryChoice } from './category-contract'

import type { CategoryChoice, ProjectCategory } from './category-contract'

const labels: Record<CategoryChoice, () => string> = {
  development: () => t('Development'),
  content: () => t('Content creation'),
  ecommerce: () => t('Ecommerce'),
  sales: () => t('Sales'),
  community: () => t('Community'),
  education: () => t('Education'),
  operations: () => t('Operations|projectCategory'),
  business: () => t('Business'),
  research: () => t('Research and intelligence'),
  support: () => t('Customer service and support'),
  personal: () => t('Personal'),
  general: () => t('General'),
  custom: () => t('Custom|projectCategory'),
}

export function categoryLabel(category?: ProjectCategory) {
  return typeof category === 'object' ? category.name : labels[categoryChoice(category)]()
}

export function categoryOptions() {
  return CATEGORY_CHOICES.map((value) => ({ value, label: labels[value]() }))
}
