import { Sprout, HandHeart } from 'lucide-react'

export const WORKSPACES = {
  bsf: {
    key: 'bsf',
    name: 'Okumkom BSF Farm',
    short: 'BSF',
    tagline: 'Waste, larvae and frass production',
    icon: Sprout,
    accent: 'green',
  },
  ffaa: {
    key: 'ffaa',
    name: 'Food For All Africa',
    short: 'FFAA',
    tagline: 'Food received, distributed and people served',
    icon: HandHeart,
    accent: 'orange',
  },
}

export const WORKSPACE_KEYS = Object.keys(WORKSPACES)
