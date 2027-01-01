import { useContext } from 'react'

import { ChatSlotsContext } from './chatSlotsContext'

export const ChatSlot = ({ at }: { at: 'line' | 'question' }) => useContext(ChatSlotsContext)[at]
