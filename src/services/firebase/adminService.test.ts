import { describe, expect, it } from 'vitest'
import { parseAdminRole } from './adminService'

describe('parseAdminRole', () => {
  it('accepts known capabilities and preserves inactive status', () => {
    expect(parseAdminRole({
      active: false,
      capabilities: ['dashboard', 'moderate_public_links'],
    })).toEqual({
      active: false,
      capabilities: ['dashboard', 'moderate_public_links'],
    })
  })

  it('returns null when no admin document exists', () => {
    expect(parseAdminRole(null)).toBeNull()
  })

  it('rejects unknown capabilities rather than silently granting partial access', () => {
    expect(() => parseAdminRole({
      active: true,
      capabilities: ['manage_everything'],
    })).toThrow('permissões administrativas desconhecidas')
  })
})
