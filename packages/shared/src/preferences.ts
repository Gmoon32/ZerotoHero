import type { UpdateInfo } from './update'

export interface AppPreferences {
  displayName: string
  avatarUrl: string
  studyFolder: string
  autoSync: boolean
  autoUpdate: boolean
}

export type { UpdateInfo } from './update'
