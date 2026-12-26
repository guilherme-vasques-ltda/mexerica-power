import { createContext } from 'react'

import type { Project } from './production'

export const ExampleProject = createContext<Project | undefined>(undefined)
