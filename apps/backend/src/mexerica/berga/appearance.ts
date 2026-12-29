import labels from './appearance.json'

/** Labels shipped with this server. A device may be running a different release. */
export function appearanceGuide(locale: string) {
  const languages = Object.keys(labels) as (keyof typeof labels)[]
  const requested = locale.replaceAll('_', '-').toLowerCase()
  const language =
    languages.find((key) => key.toLowerCase() === requested) ??
    languages.find((key) => key.split('-')[0] === requested.split('-')[0]) ??
    'en'
  const [
    settings,
    appearance,
    time,
    system,
    twelve,
    twentyFour,
    activity,
    all,
    successful,
    technical,
    zen,
    tips,
  ] = labels[language]

  return {
    source: 'desktop-appearance',
    language,
    change: 'screen_only',
    path: [settings, appearance],
    controls: {
      timeFormat: {
        name: time,
        choices: [system, twelve, twentyFour],
        effect: 'Display only. Time zone and scheduled times stay the same.',
      },
      activity: {
        name: activity,
        choices: [all, successful, technical, zen],
        effect: 'Changes which steps are visible on this device.',
      },
      waitingTips: { name: tips, effect: 'Turn tips during a long reply on or off.' },
    },
    guidance:
      'Use these exact Desktop labels. Device version, availability and current values are unknown. If an option is missing ask which platform and version they use. Do not infer permissions or claim a change.',
  }
}
