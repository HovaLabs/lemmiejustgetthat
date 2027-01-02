import {createContext} from 'react'
import type {ThemeColor} from '../../protocol'

export const ThemeColors = createContext<ThemeColor[]>([])
export const RequestColors = createContext<() => void>(() => {})
