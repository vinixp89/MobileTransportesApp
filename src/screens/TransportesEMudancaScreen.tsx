import { useEffect, useState } from 'react'
import type { NativeStackScreenProps } from '@react-navigation/native-stack'
import * as WebBrowser from 'expo-web-browser'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import api, { extrairMensagemErro } from '../api/client'
import EnderecoFields, { enderecoVazio, type Endereco } from '../components/EnderecoFields'
import RideMap from '../components/RideMap'
import { formatarDuracao, formatarPreco, obterFaixa } from '../constants/faixas'
import { useOrigemAutomatica } from '../hooks/useOrigemAutomatica'
import { useTema } from '../context/ThemeContext'
import type { Cores } from '../theme/colors'
import type { RootStackParamList } from '../navigation/types'

type Props = NativeStackScreenProps<RootStackParamList, 'TransportesEMudanca'>

// Mesmos valores do enum CategoriaEntrega do backend (serializado como número).
type Veiculo = {
  id: number
  nome: string
  capacidade: string
  exemplo: string
  icone: keyof typeof MaterialCommunityIcons.glyphMap
}

const VEICULOS: Veiculo[] = [
  { id: 0, nome: 'Moto', capacidade: 'Até 5 kg', exemplo: 'Documentos, encomendas pequenas', icone: 'motorbike' },
  { id: 1, nome: 'Carro pequeno', capacidade: 'Até 400 kg', exemplo: 'Caixas, bolsas, pequenas mudanças', icone: 'car' },
  { id: 2, nome: 'Furgão', capacidade: 'Até 800 kg', exemplo: 'Eletrodomésticos, móveis pequenos', icone: 'van-utility' },
  { id: 3, nome: 'Caminhão 3/4', capacidade: 'Até 3 toneladas', exemplo: 'Mudança completa', icone: 'truck-outline' },
  { id: 4, nome: 'Caminhão truck', capacidade: 'Até 8 toneladas', exemplo: 'Grandes mudanças, empresas', icone: 'truck' },
]

type PrecoEntrega = { veiculo: number; nome: string; valor: number }
type EstimativaEntrega = {
  origem: { latitude: number; longitude: number }
  destino: { latitude: number; longitude: number }
  distanciaEstimadaKm: number
  duracaoEstimadaMinutos: number | null
  faixa: number
  precos: PrecoEntrega[]
  avisosEndereco?: string[] | null
}

const COR_TEMA = '#0ea5e9'
const TAMANHO_MAXIMO_CARGA = 300

export default function TransportesEMudancaScreen({ navigation }: Props) {
  const { cores } = useTema()
  const styles = criarEstilos(cores)

  const [etapa, setEtapa] = useState<'form' | 'confirmando'>('form')
  const [veiculoId, setVeiculoId] = useState(VEICULOS[0].id)
  const [origem, setOrigem] = useState<Endereco>(enderecoVazio)
  const [destino, setDestino] = useState<Endereco>(enderecoVazio)
  const [descricaoCarga, setDescricaoCarga] = useState('')
  const [estimativa, setEstimativa] = useState<EstimativaEntrega | null>(null)

  const [estimando, setEstimando] = useState(false)
  const [confirmando, setConfirmando] = useState(false)
  const [confirmandoPix, setConfirmandoPix] = useState(false)
  const [erro, setErro] = useState('')

  // Preenche a origem com a localização atual, sem sobrescrever o que o cliente já escolheu.
  const { endereco: origemAutomatica } = useOrigemAutomatica()

  useEffect(() => {
    if (origemAutomatica && !origem.logradouro) {
      setOrigem(origemAutomatica)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origemAutomatica])

  const veiculo = VEICULOS.find((v) => v.id === veiculoId)!
  const origemResolvida = Boolean(origem.logradouro)
  const destinoResolvido = Boolean(destino.logradouro)
  const descricaoOk = descricaoCarga.trim().length > 0
  const podeEstimar = origemResolvida && destinoResolvido && descricaoOk

  async function handleEstimar() {
    setErro('')

    if (!origemResolvida || !destinoResolvido) {
      setErro('Escolha os endereços de origem e destino na lista de sugestões.')
      return
    }

    if (!descricaoOk) {
      setErro('Descreva o que será transportado.')
      return
    }

    setEstimando(true)

    try {
      const { data } = await api.post('/Corridas/entregas/estimar', { origem, destino })
      setEstimativa(data)
      setEtapa('confirmando')
    } catch (error) {
      setErro(extrairMensagemErro(error))
    } finally {
      setEstimando(false)
    }
  }

  function corpoPedido() {
    return { origem, destino, veiculo: veiculoId, descricaoCarga: descricaoCarga.trim() }
  }

  async function handleConfirmarCartao() {
    setErro('')
    setConfirmando(true)

    try {
      const { data } = await api.post('/Corridas/entregas/avulsa', corpoPedido())
      await WebBrowser.openBrowserAsync(data.checkoutUrl)
      navigation.replace('AcompanharCorrida', { corridaId: data.corridaId })
    } catch (error) {
      setErro(extrairMensagemErro(error))
      setConfirmando(false)
    }
  }

  async function handleConfirmarPix() {
    setErro('')
    setConfirmandoPix(true)

    try {
      const { data } = await api.post('/Corridas/entregas/avulsa-pix', corpoPedido())
      navigation.replace('PagamentoPix', {
        pagamentoGatewayId: data.pagamentoGatewayId,
        qrCodeCopiaCola: data.qrCodeCopiaCola,
        qrCodeBase64: data.qrCodeBase64,
        aoAprovar: { tipo: 'corrida', corridaId: data.corridaId },
      })
    } catch (error) {
      setErro(extrairMensagemErro(error))
      setConfirmandoPix(false)
    }
  }

  const ocupado = confirmando || confirmandoPix

  if (etapa === 'confirmando' && estimativa) {
    const faixa = obterFaixa(estimativa.faixa)
    const preco = estimativa.precos.find((p) => p.veiculo === veiculoId)
    const duracao = formatarDuracao(estimativa.duracaoEstimadaMinutos)

    return (
      <ScrollView style={styles.tela} contentContainerStyle={styles.conteudo} keyboardShouldPersistTaps="handled">
        <View style={styles.mapaContainer}>
          <RideMap origem={estimativa.origem} destino={estimativa.destino} corHex={faixa.hex} />
        </View>

        <View style={styles.headerCard}>
          <Text style={styles.headerTitulo}>
            {veiculo.nome} · {estimativa.distanciaEstimadaKm.toFixed(1).replace('.', ',')} km
            {duracao ? ` · ${duracao}` : ''}
          </Text>
          <Text style={styles.headerSubtitulo}>Carga: {descricaoCarga.trim()}</Text>
        </View>

        <Text style={styles.secaoTitulo}>Valor por veículo — faixa {faixa.nome}</Text>
        <Text style={styles.secaoSubtitulo}>Toque para trocar o veículo antes de pagar</Text>

        <View style={{ gap: 8 }}>
          {estimativa.precos.map((p) => {
            const v = VEICULOS.find((x) => x.id === p.veiculo)
            const selecionado = p.veiculo === veiculoId
            return (
              <Pressable
                key={p.veiculo}
                onPress={() => setVeiculoId(p.veiculo)}
                style={[styles.faixaLinha, { backgroundColor: faixa.hex }, !selecionado && { opacity: 0.55 }]}
              >
                <Text style={[styles.faixaNome, faixa.textoClaro && styles.textoEscuro]}>
                  {selecionado ? '● ' : '○ '}
                  {v?.nome ?? p.nome}
                </Text>
                <Text style={[styles.faixaPreco, faixa.textoClaro && styles.textoEscuro]}>{formatarPreco(p.valor)}</Text>
              </Pressable>
            )
          })}
        </View>

        {estimativa.avisosEndereco?.map((aviso) => (
          <Text key={aviso} style={styles.avisoTexto}>
            {aviso}
          </Text>
        ))}

        {erro ? <Text style={styles.erro}>{erro}</Text> : null}

        <Pressable
          onPress={handleConfirmarPix}
          disabled={ocupado || !preco}
          style={[styles.botaoConfirmar, { backgroundColor: COR_TEMA }, (ocupado || !preco) && styles.desabilitado]}
        >
          {confirmandoPix ? (
            <ActivityIndicator color={cores.branco} />
          ) : (
            <Text style={styles.botaoConfirmarTexto}>Pagar com Pix{preco ? ` · ${formatarPreco(preco.valor)}` : ''}</Text>
          )}
        </Pressable>

        <Pressable
          onPress={handleConfirmarCartao}
          disabled={ocupado || !preco}
          style={[styles.botaoVoltar, (ocupado || !preco) && styles.desabilitado]}
        >
          {confirmando ? (
            <ActivityIndicator color={cores.texto} />
          ) : (
            <Text style={styles.botaoVoltarTexto}>Pagar com cartão ou boleto</Text>
          )}
        </Pressable>

        <Pressable onPress={() => setEtapa('form')} disabled={ocupado} style={styles.botaoVoltar}>
          <Text style={styles.botaoVoltarTexto}>Voltar</Text>
        </Pressable>
      </ScrollView>
    )
  }

  return (
    <ScrollView style={styles.tela} contentContainerStyle={styles.conteudo} keyboardShouldPersistTaps="handled">
      <View style={styles.headerCard}>
        <View style={styles.headerLinha}>
          <View style={styles.headerIconeCaixa}>
            <MaterialCommunityIcons name="truck-fast-outline" size={26} color={COR_TEMA} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitulo}>Leve o que você precisa com praticidade</Text>
            <Text style={styles.headerSubtitulo}>
              Móveis, eletrodomésticos, caixas e muito mais. Preço fixo por distância, sem surpresas.
            </Text>
          </View>
        </View>
        <View style={styles.seloCaixa}>
          <Ionicons name="shield-checkmark-outline" size={14} color="#16a34a" />
          <Text style={styles.seloTexto}>Só motoristas de entrega perto de você são avisados</Text>
        </View>
      </View>

      <Text style={styles.secaoTitulo}>1. Escolha o veículo</Text>
      <View style={styles.veiculosGrid}>
        {VEICULOS.map((v) => {
          const selecionado = v.id === veiculoId
          return (
            <Pressable
              key={v.id}
              onPress={() => setVeiculoId(v.id)}
              style={[styles.veiculoCard, selecionado && { borderColor: COR_TEMA, backgroundColor: cores.cartao }]}
            >
              <MaterialCommunityIcons name={v.icone} size={28} color={selecionado ? COR_TEMA : cores.textoSecundario} />
              <Text style={[styles.veiculoNome, selecionado && { color: COR_TEMA }]}>{v.nome}</Text>
              <Text style={styles.veiculoCapacidade}>{v.capacidade}</Text>
              <Text style={styles.veiculoExemplo}>{v.exemplo}</Text>
            </Pressable>
          )
        })}
      </View>

      <Text style={styles.secaoTitulo}>2. Informe origem e destino</Text>
      <View style={styles.enderecoCaixa}>
        <EnderecoFields titulo="Origem (retirada)" valores={origem} onChange={setOrigem} />
        <EnderecoFields titulo="Destino (entrega)" valores={destino} onChange={setDestino} />
      </View>

      <Text style={styles.secaoTitulo}>3. O que será transportado?</Text>
      <TextInput
        value={descricaoCarga}
        onChangeText={setDescricaoCarga}
        maxLength={TAMANHO_MAXIMO_CARGA}
        multiline
        placeholder="Ex: geladeira, fogão e 10 caixas. Tem escada? Precisa de ajudante?"
        placeholderTextColor={cores.textoSecundario}
        style={styles.cargaInput}
      />
      <Text style={styles.contador}>
        {descricaoCarga.length}/{TAMANHO_MAXIMO_CARGA}
      </Text>

      {erro ? <Text style={styles.erro}>{erro}</Text> : null}

      <Pressable
        onPress={handleEstimar}
        disabled={estimando || !podeEstimar}
        style={[styles.botaoConfirmar, { backgroundColor: COR_TEMA }, (estimando || !podeEstimar) && styles.desabilitado]}
      >
        {estimando ? <ActivityIndicator color={cores.branco} /> : <Text style={styles.botaoConfirmarTexto}>Ver valor</Text>}
      </Pressable>

      <Pressable onPress={() => navigation.goBack()} style={styles.botaoVoltar}>
        <Text style={styles.botaoVoltarTexto}>Voltar</Text>
      </Pressable>
    </ScrollView>
  )
}

function criarEstilos(cores: Cores) {
  return StyleSheet.create({
    tela: {
      flex: 1,
      backgroundColor: cores.fundo,
    },
    conteudo: {
      padding: 16,
      paddingBottom: 40,
      gap: 16,
    },
    avisoCaixa: {
      backgroundColor: '#fef9c3',
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
    },
    avisoTexto: {
      fontSize: 12,
      color: '#854d0e',
      lineHeight: 17,
    },
    headerCard: {
      backgroundColor: cores.cartao,
      borderRadius: 16,
      padding: 16,
      gap: 12,
    },
    headerLinha: {
      flexDirection: 'row',
      gap: 12,
      alignItems: 'flex-start',
    },
    headerIconeCaixa: {
      width: 44,
      height: 44,
      borderRadius: 12,
      backgroundColor: 'rgba(14,165,233,0.12)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    headerTitulo: {
      fontSize: 15,
      fontWeight: '700',
      color: cores.texto,
    },
    headerSubtitulo: {
      marginTop: 4,
      fontSize: 12,
      color: cores.textoSecundario,
      lineHeight: 17,
    },
    seloCaixa: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      backgroundColor: 'rgba(22,163,74,0.1)',
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    seloTexto: {
      fontSize: 11,
      fontWeight: '700',
      color: '#16a34a',
    },
    secaoTitulo: {
      fontSize: 14,
      fontWeight: '700',
      color: cores.texto,
    },
    secaoSubtitulo: {
      marginTop: -12,
      fontSize: 12,
      color: cores.textoSecundario,
    },
    veiculosGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
    },
    veiculoCard: {
      width: '47%',
      borderWidth: 2,
      borderColor: 'transparent',
      backgroundColor: cores.fundo,
      borderRadius: 14,
      padding: 12,
      gap: 4,
    },
    veiculoNome: {
      fontSize: 13,
      fontWeight: '700',
      color: cores.texto,
      marginTop: 4,
    },
    veiculoCapacidade: {
      fontSize: 11,
      fontWeight: '600',
      color: cores.textoSecundario,
    },
    veiculoExemplo: {
      fontSize: 10,
      color: cores.textoSecundario,
    },
    enderecoCaixa: {
      backgroundColor: cores.cartao,
      borderRadius: 14,
      padding: 14,
      gap: 10,
    },
    enderecoInputLinha: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    enderecoPonto: {
      width: 10,
      height: 10,
      borderRadius: 5,
    },
    enderecoInput: {
      flex: 1,
      borderWidth: 1,
      borderColor: cores.borda,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 9,
      fontSize: 13,
      color: cores.texto,
      backgroundColor: cores.fundo,
    },
    inverterBotao: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-end',
    },
    inverterTexto: {
      fontSize: 12,
      fontWeight: '600',
      color: cores.textoSecundario,
    },
    mapaContainer: {
      height: 180,
      borderRadius: 14,
      overflow: 'hidden',
    },
    faixaLinha: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    faixaNome: {
      fontSize: 13,
      fontWeight: '700',
      color: cores.branco,
    },
    faixaPreco: {
      fontSize: 14,
      fontWeight: '800',
      color: cores.branco,
    },
    textoEscuro: {
      color: '#1f2937',
    },
    botaoConfirmar: {
      borderRadius: 12,
      paddingVertical: 15,
      alignItems: 'center',
    },
    botaoConfirmarTexto: {
      color: cores.branco,
      fontSize: 15,
      fontWeight: '700',
    },
    botaoVoltar: {
      borderWidth: 1,
      borderColor: cores.borda,
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center',
    },
    botaoVoltarTexto: {
      fontSize: 14,
      fontWeight: '600',
      color: cores.texto,
    },
    cargaInput: {
      minHeight: 80,
      borderWidth: 1,
      borderColor: cores.borda,
      borderRadius: 12,
      padding: 12,
      fontSize: 14,
      color: cores.texto,
      backgroundColor: cores.cartao,
      textAlignVertical: 'top',
    },
    contador: {
      marginTop: -10,
      alignSelf: 'flex-end',
      fontSize: 11,
      color: cores.textoSecundario,
    },
    erro: {
      color: '#dc2626',
      fontSize: 13,
    },
    desabilitado: {
      opacity: 0.5,
    },
  })
}
