import swaggerJsdoc from 'swagger-jsdoc';
import swaggerUi from 'swagger-ui-express';
import { Express } from 'express';
import path from 'path';

// ═══════════════════════════════════════════════════════════════════════════
// Configuração Swagger/OpenAPI 3.0 — Documentação Interativa
// ═══════════════════════════════════════════════════════════════════════════
// Conforme Seção 12 do implementation_plan_4.md
// Rota pública: GET /api-docs (sem autenticação)
// Spec JSON: GET /api-docs.json (importável no Postman)

const swaggerOptions: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'ERP Chão de Fábrica — API de Testes de Produção',
      version: '4.0.0',
      description: `
API REST para rastreamento de testes de produção calçadista.

**Funcionalidades Principais:**
- Rastreamento de bipagem por peça/setor
- Gestão de Ordens de Teste com Caixa Teste e Lote Principal
- Inspeção de Qualidade seletiva (Handoff Automático + Gate Obrigatório)
- Micro-fluxo de Corte Automático com dupla bipagem
- Micro-fluxo de Apoio com Lab interno
- Dashboard Gerencial de BI (4 KPIs)
- Ocorrências com upload de fotos
- Dossiê do Modelo (PDF via Genkit)
- RBAC Dinâmico "Zero Hardcode"
      `,
      contact: {
        name: 'Equipe de Desenvolvimento — Modelagem',
        email: 'dev.modelagem@empresa.com',
      },
    },
    servers: [
      {
        url: 'http://localhost:3001',
        description: 'Desenvolvimento',
      },
      {
        url: process.env.SWAGGER_SERVER_URL || '/',
        description: 'Servidor configurado',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Token JWT obtido via POST /api/auth/login',
        },
      },
      schemas: {
        Error: {
          type: 'object',
          properties: {
            error: { type: 'string', example: 'Descrição do erro' },
            code: { type: 'string', example: 'ERROR_CODE' },
            details: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  campo: { type: 'string' },
                  mensagem: { type: 'string' },
                },
              },
            },
          },
        },
        ValidationError: {
          type: 'object',
          required: ['error', 'code', 'detalhes'],
          properties: {
            error: { type: 'string', example: 'Dados de entrada inválidos.' },
            code: { type: 'string', example: 'VALIDATION_ERROR' },
            detalhes: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  campo: { type: 'string', example: 'body.numero' },
                  mensagem: { type: 'string', example: 'Número da peça é obrigatório.' },
                },
              },
            },
          },
        },
        Pagination: {
          type: 'object',
          properties: {
            page: { type: 'integer', example: 1 },
            limit: { type: 'integer', example: 20 },
            total: { type: 'integer', example: 150 },
            totalPages: { type: 'integer', example: 8 },
          },
        },
        Usuario: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            nomeCompleto: { type: 'string', example: 'João Silva' },
            usuario: { type: 'string', example: 'joao.silva' },
            cargo: { type: 'string', example: 'Operador de Corte' },
            email: { type: 'string', format: 'email', nullable: true, example: 'joao.silva@empresa.com' },
            ativo: { type: 'boolean', example: true },
            perfilId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            setorId: { type: 'string', format: 'uuid', nullable: true, example: '550e8400-e29b-41d4-a716-446655440000' },
            plantaId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            gestorId: { type: 'string', format: 'uuid', nullable: true, example: '550e8400-e29b-41d4-a716-446655440000' },
            ultimoAcesso: { type: 'string', format: 'date-time', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        LoginResponse: {
          type: 'object',
          properties: {
            token: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' },
            usuario: { $ref: '#/components/schemas/Usuario' },
          },
        },
        RotaModelo: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            modeloId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            setorId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            ordem: { type: 'integer', example: 1 },
            obrigatorio: { type: 'boolean', example: true },
            tipoExecucao: { type: 'string', enum: ['SEQUENCIAL', 'PARALELO'], example: 'SEQUENCIAL' },
            bipagemApenasSaida: { type: 'boolean', example: false },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        Planta: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            nome: { type: 'string', example: 'Planta Principal' },
            endereco: { type: 'string', nullable: true, example: 'Av. Brasil, 1000' },
            cidade: { type: 'string', nullable: true, example: 'Novo Hamburgo' },
            estado: { type: 'string', nullable: true, example: 'RS' },
            ativo: { type: 'boolean', example: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        Setor: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            plantaId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            nome: { type: 'string', example: 'Corte Automático' },
            tipoOpcaoId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            ordemFluxo: { type: 'integer', example: 2 },
            isCondicional: { type: 'boolean', example: false },
            ativo: { type: 'boolean', example: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        Marca: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            nome: { type: 'string', example: 'Nike' },
            logoUrl: { type: 'string', nullable: true, example: 'https://logo.url/nike.png' },
            ativo: { type: 'boolean', example: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        Modelo: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            marcaId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            codigoProduto: { type: 'string', example: 'MOD-992' },
            nome: { type: 'string', example: 'Air Max 90' },
            mfmReferenciaUrl: { type: 'string', nullable: true, example: 'https://mfm.url/airmax90' },
            fichaTecnicaUrl: { type: 'string', nullable: true, example: 'https://tech.url/airmax90.pdf' },
            temporada: { type: 'string', nullable: true, example: '2026-Q2' },
            status: { type: 'string', enum: ['CADASTRADO', 'EM_TESTE', 'LIBERADO', 'NAO_LIBERADO'], example: 'CADASTRADO' },
            ativo: { type: 'boolean', example: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        Peca: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            modeloId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            nome: { type: 'string', example: 'Cabedal Couro' },
            codigoBarras: { type: 'string', nullable: true, example: 'PEC-123456789' },
            descricao: { type: 'string', nullable: true, example: 'Cabedal cortado em couro bovino' },
            setorCorteOpcaoId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        OrdemTeste: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            modeloId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            plantaId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            criadoPorId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            codigoBarras: { type: 'string', example: 'OT-987654321' },
            dataInicio: { type: 'string', format: 'date-time' },
            dataFimPrevista: { type: 'string', format: 'date-time', nullable: true },
            dataFimReal: { type: 'string', format: 'date-time', nullable: true },
            prioridadePcp: { type: 'string', example: 'ALTA' },
            status: { type: 'string', example: 'AGUARDANDO_MATERIAL' },
            liberadoProducao: { type: 'boolean', example: false },
            possuiCaixaTeste: { type: 'boolean', example: false },
            observacoes: { type: 'string', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        Rastreamento: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            ordemTesteId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            pecaId: { type: 'string', format: 'uuid', nullable: true, example: '550e8400-e29b-41d4-a716-446655440000' },
            setorId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            estacaoId: { type: 'string', format: 'uuid', nullable: true, example: '550e8400-e29b-41d4-a716-446655440000' },
            operadorEntradaId: { type: 'string', format: 'uuid', nullable: true, example: '550e8400-e29b-41d4-a716-446655440000' },
            operadorSaidaId: { type: 'string', format: 'uuid', nullable: true, example: '550e8400-e29b-41d4-a716-446655440000' },
            inspecaoSaidaId: { type: 'string', format: 'uuid', nullable: true },
            tipoLote: { type: 'string', enum: ['LOTE_PRINCIPAL', 'CAIXA_TESTE'], example: 'LOTE_PRINCIPAL' },
            dataEntrada: { type: 'string', format: 'date-time', nullable: true },
            dataSaida: { type: 'string', format: 'date-time', nullable: true },
            tempoPermanenciaMin: { type: 'integer', nullable: true, example: 45 },
            status: { type: 'string', enum: ['EM_PROCESSO', 'CONCLUIDO', 'REPROVADO', 'EM_RETRABALHO'], example: 'EM_PROCESSO' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        DashboardKpisQuery: {
          type: 'object',
          additionalProperties: false,
          properties: {
            plantaId: { type: 'string', format: 'uuid', nullable: true },
            setorId: { type: 'string', format: 'uuid', nullable: true },
            dataInicio: { type: 'string', format: 'date', nullable: true },
            dataFim: { type: 'string', format: 'date', nullable: true },
          },
        },
        AdminCreatePerfilInput: {
          type: 'object',
          additionalProperties: false,
          required: ['nome'],
          properties: {
            nome: { type: 'string', minLength: 2, maxLength: 50, example: 'OPERACAO_CORTE' },
            descricao: { type: 'string', maxLength: 500, nullable: true },
          },
        },
        AdminUpdatePerfilInput: {
          type: 'object',
          additionalProperties: false,
          properties: {
            nome: { type: 'string', minLength: 2, maxLength: 50 },
            descricao: { type: 'string', maxLength: 500, nullable: true },
            ativo: { type: 'boolean' },
          },
        },
        AdminCreateMarcaInput: {
          type: 'object',
          additionalProperties: false,
          required: ['nome'],
          properties: {
            nome: { type: 'string', minLength: 1, maxLength: 100, example: 'Fila' },
            corHex: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', nullable: true, example: '#2563eb' },
          },
        },
        AdminUpdateMarcaInput: {
          type: 'object',
          additionalProperties: false,
          properties: {
            nome: { type: 'string', minLength: 1, maxLength: 100 },
            corHex: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', nullable: true, example: '#2563eb' },
            ativo: { type: 'boolean' },
          },
        },
        AdminCreateModeloInput: {
          type: 'object',
          additionalProperties: false,
          required: ['marcaId', 'codigoProduto', 'nome', 'pecas'],
          properties: {
            marcaId: { type: 'string', format: 'uuid' },
            codigoProduto: { type: 'string', pattern: '^[0-9]+$', maxLength: 50, example: '2056985' },
            nome: { type: 'string', minLength: 1, maxLength: 150, example: 'KR LITE' },
            dataCorte: { type: 'string', nullable: true },
            mfmReferenciaUrl: { type: 'string', format: 'uri', nullable: true },
            fichaTecnicaUrl: { type: 'string', format: 'uri', nullable: true },
            pecas: {
              type: 'array',
              minItems: 2,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['catalogoPecaId', 'setorCorteOpcaoId'],
                properties: {
                  catalogoPecaId: { type: 'string', format: 'uuid' },
                  setorCorteOpcaoId: { type: 'string', format: 'uuid' },
                },
              },
            },
          },
        },
        AdminCreateModeloRascunhoInput: {
          type: 'object',
          additionalProperties: false,
          required: ['marcaId', 'codigoProduto', 'nome'],
          properties: {
            marcaId: { type: 'string', format: 'uuid' },
            codigoProduto: { type: 'string', pattern: '^[0-9]+$', maxLength: 50, example: '2056985' },
            nome: { type: 'string', minLength: 1, maxLength: 150, example: 'KR LITE' },
            dataCorte: { type: 'string', format: 'date', nullable: true },
          },
        },
        AdminUpdatePrevisaoCorteInput: {
          type: 'object',
          additionalProperties: false,
          required: ['dataCorte'],
          properties: {
            dataCorte: { type: 'string', format: 'date', example: '2026-12-01' },
          },
        },
        AdminAtualizarPecasModeloInput: {
          type: 'object',
          additionalProperties: false,
          required: ['pecas'],
          properties: {
            pecas: {
              type: 'array',
              minItems: 2,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['catalogoPecaId', 'setorCorteOpcaoId'],
                properties: {
                  id: { type: 'string', format: 'uuid' },
                  catalogoPecaId: { type: 'string', format: 'uuid' },
                  setorCorteOpcaoId: { type: 'string', format: 'uuid' },
                },
              },
            },
          },
        },
        AdminPatchSetorInput: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ativo: { type: 'boolean' },
            nome: { type: 'string', minLength: 1, maxLength: 100 },
            ordemFluxo: { type: 'integer', minimum: 0, maximum: 10000 },
            isCondicional: { type: 'boolean' },
            slaPadraoMin: { type: 'integer', minimum: 1, maximum: 10080, example: 480 },
          },
        },
        AdminPatchPlantaInput: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ativo: { type: 'boolean' },
            nome: { type: 'string', minLength: 1, maxLength: 150 },
            endereco: { type: 'string', maxLength: 255, nullable: true },
            cidade: { type: 'string', maxLength: 100, nullable: true },
            estado: { type: 'string', maxLength: 2, nullable: true },
          },
        },
        AdminCriarTransicaoInput: {
          type: 'object',
          additionalProperties: false,
          required: ['statusOrigem', 'statusDestino', 'acaoNecessaria'],
          properties: {
            statusOrigem: { type: 'string', minLength: 2, maxLength: 50 },
            statusDestino: { type: 'string', minLength: 2, maxLength: 50 },
            acaoNecessaria: { type: 'string', minLength: 2, maxLength: 100 },
            permissaoNecessaria: { type: 'string', maxLength: 100, nullable: true },
            exigeChecklist: { type: 'boolean', default: false },
            bloqueiaSeDivergencia: { type: 'boolean', default: false },
            setorTipo: { type: 'string', maxLength: 50, nullable: true },
            descricao: { type: 'string', maxLength: 500, nullable: true },
            ordem: { type: 'integer', minimum: 0, maximum: 10000 },
            ativo: { type: 'boolean', default: true },
          },
        },
        AdminAtualizarTransicaoInput: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ativo: { type: 'boolean' },
            exigeChecklist: { type: 'boolean' },
            bloqueiaSeDivergencia: { type: 'boolean' },
            descricao: { type: 'string', maxLength: 500, nullable: true },
            ordem: { type: 'integer', minimum: 0, maximum: 10000 },
          },
        },
        AdminUpdatePermissaoItemInput: {
          type: 'object',
          additionalProperties: false,
          required: ['perfilId', 'acao', 'permitido'],
          properties: {
            perfilId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            setorId: { type: 'string', format: 'uuid', nullable: true, example: null },
            acao: { type: 'string', minLength: 1, example: 'BIPAR_ENTRADA' },
            permitido: { type: 'boolean', example: true },
          },
        },
        AdminUpdateUsuarioPerfilInput: {
          type: 'object',
          additionalProperties: false,
          required: ['perfilId'],
          properties: {
            perfilId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            setorId: { type: 'string', format: 'uuid', nullable: true },
          },
        },
        AdminUpdatePausaSlaInput: {
          type: 'object',
          additionalProperties: false,
          required: ['permitido'],
          properties: {
            permitido: { type: 'boolean', example: true },
          },
        },
        DossieGerarInput: {
          type: 'object',
          additionalProperties: false,
          required: ['ordemTesteId'],
          properties: {
            ordemTesteId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
          },
        },
        AuthLoginInput: {
          type: 'object',
          additionalProperties: false,
          required: ['usuario', 'senha'],
          properties: {
            usuario: { type: 'string', minLength: 1, maxLength: 100, example: 'admin.erp' },
            senha: { type: 'string', minLength: 1, maxLength: 255, example: 'SenhaSegura123!' },
            unidade: { type: 'string', minLength: 1, maxLength: 20, example: 'SEST' },
          },
        },
        AuthValidarCrachaInput: {
          type: 'object',
          additionalProperties: false,
          required: ['codigoCredencial'],
          properties: {
            codigoCredencial: { type: 'string', minLength: 1, maxLength: 120, example: 'RF-884920' },
          },
        },
        InspecaoCreateInput: {
          type: 'object',
          additionalProperties: false,
          required: ['ordemTesteId', 'setorId', 'tipoInspecao', 'tipoLote', 'resultado'],
          properties: {
            ordemTesteId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            setorId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440001' },
            tipoInspecao: {
              type: 'string',
              enum: ['SAIDA_SETOR', 'FORMAL', 'LABORATORIO', 'LABORATORIO_APOIO'],
              example: 'SAIDA_SETOR',
            },
            tipoLote: {
              type: 'string',
              enum: ['LOTE_PRINCIPAL', 'CAIXA_TESTE'],
              example: 'LOTE_PRINCIPAL',
            },
            resultado: {
              type: 'string',
              enum: ['APROVADO', 'REPROVADO', 'APROVADO_PARCIAL', 'APROVADO_CONCESSAO'],
              example: 'APROVADO',
            },
            observacoes: { type: 'string', nullable: true },
            setorDestinoId: { type: 'string', format: 'uuid', nullable: true },
            pecaId: { type: 'string', format: 'uuid', nullable: true },
            tipoDivergencia: { type: 'string', default: 'QUALIDADE' },
            gravidade: { type: 'string', default: 'ALTA' },
            descricaoDefeito: { type: 'string', nullable: true },
          },
        },
        InspecaoRetrabalhoInput: {
          type: 'object',
          additionalProperties: false,
          required: ['inspecaoId', 'setorDestinoId', 'descricaoDefeito'],
          properties: {
            inspecaoId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            setorDestinoId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            descricaoDefeito: { type: 'string', minLength: 5, example: 'Costura torta no calcanhar' },
            responsavelRetrabalhoId: { type: 'string', format: 'uuid', nullable: true },
          },
        },
        OcorrenciaCreateInput: {
          type: 'object',
          additionalProperties: false,
          required: ['ordemTesteId', 'setorId', 'titulo', 'descricao', 'tipoOcorrencia', 'gravidade'],
          properties: {
            ordemTesteId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            rastreamentoId: { type: 'string', format: 'uuid', nullable: true },
            setorId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            titulo: { type: 'string', minLength: 3, maxLength: 200, example: 'Parada de prensa' },
            descricao: { type: 'string', minLength: 5, example: 'Queda de rendimento da prensa de vulcanização' },
            tipoOcorrencia: {
              type: 'string',
              enum: [
                'GARGALO_MAQUINA',
                'FALTA_MATERIAL',
                'PROBLEMA_QUALIDADE',
                'BLOQUEIO_PROCESSO',
                'ACIDENTE_TRABALHO',
                'LIBERACAO_PARCIAL',
                'AGUARDANDO_RESPOSTA_SUL',
                'OUTRO',
              ],
              example: 'GARGALO_MAQUINA',
            },
            gravidade: {
              type: 'string',
              enum: ['BAIXA', 'MEDIA', 'ALTA', 'CRITICA'],
              example: 'ALTA',
            },
            interrompeSla: { type: 'boolean', default: false },
            codigoCrachao: { type: 'string', nullable: true },
          },
        },
        OcorrenciaResolverInput: {
          type: 'object',
          additionalProperties: false,
          properties: {
            resolucaoDescricao: { type: 'string', maxLength: 1000, nullable: true },
          },
        },
        EtiquetaDtoItemInput: {
          type: 'object',
          additionalProperties: false,
          required: [
            'codigoPeca',
            'tamanho',
            'quantidade',
            'modelo',
            'versao',
            'produtoDescricao',
            'ordemTeste',
            'pacote',
            'documento',
            'semana',
            'material',
            'itens',
            'talao',
            'codigoBarras',
          ],
          properties: {
            codigoPeca: { type: 'string' },
            tamanho: { type: 'string' },
            quantidade: { type: 'integer', minimum: 1 },
            modelo: { type: 'string' },
            versao: { type: 'string' },
            produtoDescricao: { type: 'string' },
            ordemTeste: { type: 'string' },
            pacote: { type: 'string' },
            documento: { type: 'string' },
            semana: { type: 'string' },
            material: { type: 'string' },
            itens: { type: 'string' },
            talao: { type: 'string' },
            codigoBarras: { type: 'string' },
            possuiCaixaTeste: { type: 'boolean' },
            plantaNome: { type: 'string' },
            tipoLote: { type: 'string', enum: ['CAIXA_TESTE', 'LOTE_PRINCIPAL'] },
            tipoEtiqueta: { type: 'string', enum: ['SETOR', 'CORTE'] },
            setorNome: { type: 'string' },
            detalhe: { type: 'string' },
            ordemEtapa: { type: 'integer' },
            rotaVersao: { type: 'integer' },
            copias: { type: 'integer', minimum: 1, maximum: 10 },
          },
        },
        EtiquetaImprimirInput: {
          type: 'object',
          additionalProperties: false,
          required: ['etiquetas'],
          properties: {
            setorId: { type: 'string', format: 'uuid' },
            etiquetas: {
              type: 'array',
              minItems: 1,
              items: { $ref: '#/components/schemas/EtiquetaDtoItemInput' },
            },
          },
        },
        EtiquetaGerarInput: {
          type: 'object',
          additionalProperties: false,
          required: ['ordemTesteIds', 'setorId', 'tipoLote'],
          properties: {
            ordemTesteIds: {
              type: 'array',
              minItems: 1,
              items: { type: 'string', format: 'uuid' },
            },
            setorId: { type: 'string', format: 'uuid' },
            tipoLote: { type: 'string', enum: ['CAIXA_TESTE', 'LOTE_PRINCIPAL'] },
          },
        },
        EtiquetaTicketsSetorInput: {
          type: 'object',
          additionalProperties: false,
          required: ['ordemTesteId'],
          properties: {
            ordemTesteId: { type: 'string', format: 'uuid' },
            ticketIds: {
              type: 'array',
              minItems: 1,
              items: { type: 'string', format: 'uuid' },
            },
            tipoLote: { type: 'string', enum: ['CAIXA_TESTE', 'LOTE_PRINCIPAL'] },
          },
        },
        EtiquetaTicketsOrdemInput: {
          type: 'object',
          additionalProperties: false,
          required: ['ordemTesteId'],
          properties: {
            ordemTesteId: { type: 'string', format: 'uuid' },
          },
        },
        RotaItemInput: {
          type: 'object',
          additionalProperties: false,
          required: ['setorId', 'ordem'],
          properties: {
            setorId: { type: 'string', format: 'uuid' },
            ordem: { type: 'integer', minimum: 1 },
            obrigatorio: { type: 'boolean', default: true },
            tipoExecucao: { type: 'string', enum: ['SEQUENCIAL', 'PARALELO'], default: 'SEQUENCIAL' },
            bipagemApenasSaida: { type: 'boolean', default: false },
          },
        },
        RotaSalvarInput: {
          type: 'object',
          additionalProperties: false,
          required: ['plantaId', 'rota'],
          properties: {
            plantaId: { type: 'string', format: 'uuid' },
            rota: {
              type: 'array',
              minItems: 1,
              items: { $ref: '#/components/schemas/RotaItemInput' },
            },
            slasPorSetor: {
              type: 'object',
              nullable: true,
              additionalProperties: { type: 'integer', minimum: 1, maximum: 10080 },
            },
            slaCorteAutomaticoMin: {
              type: 'integer',
              minimum: 1,
              maximum: 10080,
              nullable: true,
            },
          },
        },
        LoteCriarOrdemPcpInput: {
          type: 'object',
          additionalProperties: false,
          required: ['modeloId', 'plantaId'],
          properties: {
            modeloId: { type: 'string', format: 'uuid' },
            plantaId: { type: 'string', format: 'uuid' },
            prioridadePcp: { type: 'string', enum: ['BAIXA', 'NORMAL', 'MEDIA', 'ALTA', 'URGENTE'], default: 'NORMAL' },
            permitirAvancoParcial: { type: 'boolean', default: false },
            dataCorte: { type: 'string', format: 'date', nullable: true },
            observacoes: { type: 'string', nullable: true },
          },
        },
        LoteSalvarPecasModelagemInput: {
          type: 'object',
          additionalProperties: false,
          required: ['possuiCaixaTeste', 'pecas'],
          properties: {
            possuiCaixaTeste: { type: 'boolean' },
            pecas: {
              type: 'array',
              minItems: 2,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['catalogoPecaId', 'setorCorteOpcaoId'],
                properties: {
                  id: { type: 'string', format: 'uuid' },
                  catalogoPecaId: { type: 'string', format: 'uuid' },
                  setorCorteOpcaoId: { type: 'string', format: 'uuid' },
                },
              },
            },
          },
        },
        LoteFinalizarModelagemInput: {
          type: 'object',
          additionalProperties: false,
          properties: {
            slasPorSetor: {
              type: 'object',
              nullable: true,
              additionalProperties: { type: 'number', minimum: 0 },
            },
          },
        },
        LoteFinalizarWizardInput: {
          type: 'object',
          additionalProperties: false,
          required: ['modelo', 'pecas', 'rota', 'ordem'],
          properties: {
            modelo: {
              type: 'object',
              additionalProperties: false,
              required: ['marcaId', 'codigoProduto', 'nome'],
              properties: {
                marcaId: { type: 'string', format: 'uuid' },
                codigoProduto: { type: 'string', pattern: '^[0-9]+$' },
                nome: { type: 'string', minLength: 1, maxLength: 150 },
              },
            },
            pecas: {
              type: 'array',
              minItems: 2,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['catalogoPecaId', 'setorCorteOpcaoId'],
                properties: {
                  catalogoPecaId: { type: 'string', format: 'uuid' },
                  setorCorteOpcaoId: { type: 'string', format: 'uuid' },
                },
              },
            },
            rota: {
              type: 'array',
              minItems: 1,
              items: { $ref: '#/components/schemas/RotaItemInput' },
            },
            ordem: {
              type: 'object',
              additionalProperties: false,
              required: ['plantaId'],
              properties: {
                plantaId: { type: 'string', format: 'uuid' },
                prioridadePcp: { type: 'string', enum: ['BAIXA', 'NORMAL', 'MEDIA', 'ALTA', 'URGENTE'], default: 'NORMAL' },
                possuiCaixaTeste: { type: 'boolean', default: false },
                permitirAvancoParcial: { type: 'boolean', default: false },
                observacoes: { type: 'string', nullable: true },
                slasPorSetor: {
                  type: 'object',
                  nullable: true,
                  additionalProperties: { type: 'integer', minimum: 0 },
                },
              },
            },
          },
        },
        LoteCreateInput: {
          type: 'object',
          additionalProperties: false,
          required: ['modeloId', 'plantaId'],
          properties: {
            modeloId: { type: 'string', format: 'uuid' },
            plantaId: { type: 'string', format: 'uuid' },
            prioridadePcp: { type: 'string', default: 'NORMAL' },
            possuiCaixaTeste: { type: 'boolean', default: false },
            permitirAvancoParcial: { type: 'boolean', default: false },
            observacoes: { type: 'string', nullable: true },
            slasPorSetor: {
              type: 'object',
              nullable: true,
              additionalProperties: { type: 'number' },
            },
          },
        },
        LoteUpdateInput: {
          type: 'object',
          additionalProperties: false,
          properties: {
            status: { type: 'string' },
            liberadoProducao: { type: 'boolean' },
            permitirAvancoParcial: { type: 'boolean' },
            observacoes: { type: 'string', nullable: true },
          },
        },
        LoteManutencaoInput: {
          type: 'object',
          additionalProperties: false,
          properties: {
            slasPorSetor: {
              type: 'object',
              nullable: true,
              additionalProperties: { type: 'number', minimum: 0 },
            },
            slas_por_setor: {
              type: 'object',
              nullable: true,
              additionalProperties: { type: 'number', minimum: 0 },
            },
            permitirAvancoParcial: { type: 'boolean' },
            pecas: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['id', 'setorCorteOpcaoId'],
                properties: {
                  id: { type: 'string', format: 'uuid' },
                  setorCorteOpcaoId: { type: 'string', format: 'uuid' },
                },
              },
            },
          },
        },
        LoteTransicionarInput: {
          type: 'object',
          additionalProperties: false,
          required: ['statusDestino', 'acao'],
          properties: {
            statusDestino: { type: 'string', minLength: 1 },
            acao: { type: 'string', minLength: 1 },
            justificativa: { type: 'string' },
          },
        },
        CorteDistribuirInput: {
          type: 'object',
          additionalProperties: false,
          required: ['ordemTesteId'],
          properties: {
            ordemTesteId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
          },
        },
        CorteBiparInput: {
          type: 'object',
          additionalProperties: false,
          required: ['codigoPeca', 'codigoMaquina'],
          properties: {
            codigoPeca: { type: 'string', minLength: 1, maxLength: 120, example: 'PEC-987654' },
            codigoMaquina: { type: 'string', minLength: 1, maxLength: 120, example: 'MAQ-CORTE-02' },
          },
        },
        ApoioEtapaInput: {
          type: 'object',
          additionalProperties: false,
          required: ['ordemTesteId', 'etapaApoioTipo', 'status'],
          properties: {
            ordemTesteId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            etapaApoioTipo: {
              type: 'string',
              enum: ['SERIGRAFIA', 'BORDADO', 'COSTURA_PROGRAMADA', 'LABORATORIO'],
              example: 'SERIGRAFIA',
            },
            status: {
              type: 'string',
              enum: ['AGUARDANDO_INICIO', 'EM_ANDAMENTO', 'CONCLUIDO', 'SUSPENSO'],
              example: 'EM_ANDAMENTO',
            },
          },
        },
        ApoioLaboratorioInput: {
          type: 'object',
          additionalProperties: false,
          required: ['ordemTesteId'],
          properties: {
            ordemTesteId: { type: 'string', format: 'uuid', example: '550e8400-e29b-41d4-a716-446655440000' },
            descricaoAnalise: { type: 'string', maxLength: 500, nullable: true, example: 'Teste de tração e adesão do solado' },
          },
        },
        FichaTecnicaPreviewResponse: {
          type: 'object',
          properties: {
            modelo: {
              type: 'object',
              properties: {
                codigoProduto: { type: 'string', example: '1176158' },
                referencia: { type: 'string', nullable: true, example: '1176158' },
                nome: { type: 'string', example: 'TENIS NIKE AIR MAX' },
                cor: { type: 'string', nullable: true, example: 'PRETO/BRANCO' },
                existenteId: { type: 'string', format: 'uuid', nullable: true },
              },
            },
            marca: {
              type: 'object',
              nullable: true,
              properties: {
                id: { type: 'string', format: 'uuid' },
                nome: { type: 'string', example: 'NIKE' },
              },
            },
            pecas: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  catalogoPecaId: { type: 'string', format: 'uuid' },
                  numero: { type: 'string', example: '026' },
                  codigoPecaErp: { type: 'string', example: '2026' },
                  nome: { type: 'string', example: 'GASPEA-1' },
                  descricao: { type: 'string', nullable: true },
                  camadas: { type: 'string', nullable: true },
                  componenteOrigem: { type: 'string', nullable: true },
                  setorCorteOpcaoId: { type: 'string', format: 'uuid' },
                  setorCorteOpcaoValor: { type: 'string', example: 'Lectra' },
                  setorCorteOpcaoLabel: { type: 'string', example: 'Lectra' },
                },
              },
            },
            rotaSugerida: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  setorId: { type: 'string', format: 'uuid' },
                  setorNome: { type: 'string', example: 'Costura' },
                  setorTipo: { type: 'string', nullable: true, example: 'COSTURA' },
                  ordem: { type: 'integer', example: 1 },
                  slaAlvoMin: { type: 'integer', example: 480 },
                  obrigatorio: { type: 'boolean' },
                  tipoExecucao: { type: 'string', enum: ['SEQUENCIAL', 'PARALELO'] },
                  bipagemApenasSaida: { type: 'boolean' },
                  origemProcesso: { type: 'string', example: 'COSTURA' },
                },
              },
            },
            incluirPreFabricado: { type: 'boolean' },
            incluirVulcanizado: { type: 'boolean' },
            alertas: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  tipo: { type: 'string' },
                  mensagem: { type: 'string' },
                },
              },
            },
          },
        },
        FichaTecnicaImportJsonInput: {
          type: 'object',
          additionalProperties: false,
          required: ['marcaId', 'modelo', 'pecas', 'rota'],
          properties: {
            plantaId: { type: 'string', format: 'uuid' },
            marcaId: { type: 'string', format: 'uuid' },
            modelo: {
              type: 'object',
              additionalProperties: false,
              required: ['codigoProduto', 'nome'],
              properties: {
                codigoProduto: { type: 'string', example: '1176158' },
                nome: { type: 'string', example: 'TENIS NIKE AIR MAX' },
                referencia: { type: 'string', nullable: true },
                cor: { type: 'string', nullable: true },
              },
            },
            pecas: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['catalogoPecaId', 'setorCorteOpcaoId'],
                properties: {
                  catalogoPecaId: { type: 'string', format: 'uuid' },
                  setorCorteOpcaoId: { type: 'string', format: 'uuid' },
                  descricao: { type: 'string', nullable: true },
                },
              },
            },
            rota: {
              type: 'array',
              minItems: 1,
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['setorId', 'ordem'],
                properties: {
                  setorId: { type: 'string', format: 'uuid' },
                  ordem: { type: 'integer', minimum: 1 },
                  slaAlvoMin: { type: 'integer', minimum: 1, maximum: 10080 },
                  obrigatorio: { type: 'boolean' },
                  tipoExecucao: { type: 'string', enum: ['SEQUENCIAL', 'PARALELO'] },
                  bipagemApenasSaida: { type: 'boolean' },
                },
              },
            },
            incluirPreFabricado: { type: 'boolean' },
            incluirVulcanizado: { type: 'boolean' },
          },
        },
        FichaTecnicaImportResponse: {
          type: 'object',
          properties: {
            operacao: { type: 'string', enum: ['CRIADO', 'ATUALIZADO'] },
            modelo: {
              type: 'object',
              properties: {
                id: { type: 'string', format: 'uuid' },
                codigoProduto: { type: 'string' },
                nome: { type: 'string' },
                marcaId: { type: 'string', format: 'uuid' },
                marcaNome: { type: 'string' },
              },
            },
            plantaId: { type: 'string', format: 'uuid' },
            totalPecas: { type: 'integer' },
            totalEtapasRota: { type: 'integer' },
            rotaVersao: { type: 'integer' },
            alertas: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  tipo: { type: 'string' },
                  mensagem: { type: 'string' },
                },
              },
            },
          },
        },
      },
      responses: {
        ValidationError: {
          description: 'Dados de entrada inválidos (Zod validateRequest)',
          content: {
            'application/json': {
              schema: {
                $ref: '#/components/schemas/ValidationError',
              },
            },
          },
        },
      },
    },
    security: [{ bearerAuth: [] }],
    tags: [
      { name: 'auth', description: 'Autenticação e tokens' },
      { name: 'lotes', description: 'Ordens de Teste e Lotes de Produção' },
      { name: 'rastreamentos', description: 'Bipagem e movimentação' },
      { name: 'inspecoes', description: 'Qualidade e laboratório' },
      { name: 'corte', description: 'Micro-fluxo de corte por máquina' },
      { name: 'apoio', description: 'Micro-fluxo do setor de apoio' },
      { name: 'ocorrencias', description: 'Gargalos e problemas' },
      { name: 'dossie', description: 'Relatório final em PDF' },
      { name: 'dashboard', description: 'KPIs e BI gerencial' },
      { name: 'admin', description: 'Gestão de usuários e RBAC' },
      { name: 'configuracoes', description: 'Config dinâmicas e opções' },
    ],
  },
  /**
   * @swagger
   * 
   * 
   */
  // Onde ficam as anotações JSDoc nos arquivos de rota
  apis: [
    path.join(__dirname, '../routes/**/*.{ts,js}'),
    path.join(__dirname, '../controllers/**/*.{ts,js}'),
    path.join(__dirname, '../schemas/**/*.{ts,js}'),
    path.join(__dirname, '../**/*.{ts,js}'),
    path.join(__dirname, '../../dist/routes/**/*.{ts,js}'),
    path.join(__dirname, '../../dist/controllers/**/*.{ts,js}'),
    path.join(__dirname, '../../dist/schemas/**/*.{ts,js}'),
    path.join(__dirname, '../../dist/**/*.js')
  ],
};

const swaggerSpec = swaggerJsdoc(swaggerOptions);

export function swaggerSetup(app: Express): void {
  // Swagger UI interativo na rota /api-docs
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customCss: '.swagger-ui .topbar { display: none }',
    customSiteTitle: 'ERP Modelagem — API Docs',
    swaggerOptions: {
      persistAuthorization: true,
      tryItOutEnabled: true,
    },
  }));

  // Endpoint JSON da spec (para importação no Postman)
  app.get('/api-docs.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.send(swaggerSpec);
  });
}
