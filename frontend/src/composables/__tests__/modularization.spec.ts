import { describe, expect, it } from 'vitest'
import { validarPosicionamento } from '../useRouteBuilder'
import { isPerfilSistema, isUsuarioAdminAutomacao } from '../useAdminRbac'

describe('useRouteBuilder - validarPosicionamento', () => {
  it('bloqueia qualquer setor flutuante antes do Apoio', () => {
    const res = validarPosicionamento('costura-programada', 'zoneAntesApoio')
    expect(res.valido).toBe(false)
    expect(res.mensagem).toContain('antes do Apoio')
  })

  it('permite Costura Programada apenas nas zonas válidas e bloqueia após Montagem', () => {
    expect(validarPosicionamento('costura-programada', 'zoneJuntoApoio').valido).toBe(true)
    expect(validarPosicionamento('costura-programada', 'zoneEntreApoioCostura').valido).toBe(true)
    expect(validarPosicionamento('costura-programada', 'zoneJuntoCostura').valido).toBe(true)
    expect(validarPosicionamento('costura-programada', 'zonePosMontagem').valido).toBe(false)
  })

  it('permite Bordado apenas entre Apoio e Montagem', () => {
    expect(validarPosicionamento('bordado', 'zoneEntreApoioCostura').valido).toBe(true)
    expect(validarPosicionamento('bordado', 'zoneEntreCosturaMontagem').valido).toBe(true)
    expect(validarPosicionamento('bordado', 'zoneJuntoApoio').valido).toBe(false)
  })

  it('permite Pré-Fabricado antes, junto ou após Montagem', () => {
    expect(validarPosicionamento('pre-fabricado', 'zoneEntreCosturaMontagem').valido).toBe(true)
    expect(validarPosicionamento('pre-fabricado', 'zoneJuntoMontagem').valido).toBe(true)
    expect(validarPosicionamento('pre-fabricado', 'zonePosMontagem').valido).toBe(true)
    expect(validarPosicionamento('pre-fabricado', 'zoneJuntoCostura').valido).toBe(false)
  })
})

describe('useAdminRbac - helpers de domínio', () => {
  it('identifica usuários ADMIN_AUTOMACAO pelo perfil do banco e perfis protegidos do sistema', () => {
    expect(isUsuarioAdminAutomacao({ perfil: { id: 'p-1', nome: 'ADMIN_AUTOMACAO', descricao: null } })).toBe(true)
    expect(isUsuarioAdminAutomacao({ perfil: { id: 'p-2', nome: 'OPERADOR', descricao: null } })).toBe(false)
    expect(isPerfilSistema('ADMIN_AUTOMACAO')).toBe(true)
    expect(isPerfilSistema('ADMIN')).toBe(true)
    expect(isPerfilSistema('OPERADOR')).toBe(false)
  })
})
