'use client'

import { Children, isValidElement, useState, type ReactNode } from 'react'
import { Volume2 } from 'lucide-react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import type { AppSettings } from '@/lib/types'
import { speakDialogueLine, voiceProfileFor } from '@/lib/tts-voice'
import { cn } from '@/lib/utils'

const DIALOGUE_RE = /(「[^」]+」|“[^”]+”)/g

function DialogueSpan({ quote, characterName, pleasure, settings }: { quote: string; characterName?: string; pleasure?: number; settings?: AppSettings }) {
  const [playing, setPlaying] = useState(false)
  const profile = voiceProfileFor(characterName)
  return (
    <span className="inline">
      <span className="text-pink-100 font-medium drop-shadow-[0_0_8px_rgba(244,114,182,0.18)]">
        {quote}
      </span>
      <button
        type="button"
        data-testid="tts-speak-btn"
        onClick={(e) => {
          e.stopPropagation()
          void speakDialogueLine(quote, characterName, settings, setPlaying, pleasure ?? 0)
        }}
        title={playing ? '停止朗读' : `朗读台词（${profile.label}声线）`}
        aria-label={playing ? '停止朗读台词' : '朗读这句台词'}
        className={cn(
          'inline-flex items-center justify-center align-middle ml-1 rounded-full border px-1 py-0.5 transition-all',
          playing
            ? 'border-pink-400/80 bg-pink-500/25 text-pink-200 animate-pulse'
            : 'border-pink-400/25 bg-pink-500/10 text-pink-200/65 hover:text-pink-100 hover:border-pink-400/60 hover:bg-pink-500/20',
        )}
      >
        <Volume2 className="w-2.5 h-2.5" />
      </button>
    </span>
  )
}

function tintDialogue(nodes: ReactNode, characterName?: string, pleasure?: number, settings?: AppSettings): ReactNode {
  return Children.map(nodes, (child, idx) => {
    if (typeof child === 'string') {
      const parts = child.split(DIALOGUE_RE)
      if (parts.length === 1) return child
      return parts.map((part, pIdx) => {
        if (!part) return null
        const isQuote = (part.startsWith('「') && part.endsWith('」')) || (part.startsWith('“') && part.endsWith('”'))
        return isQuote ? (
          <DialogueSpan key={`q-${idx}-${pIdx}`} quote={part} characterName={characterName} pleasure={pleasure} settings={settings} />
        ) : (
          part
        )
      })
    }
    if (isValidElement<{ children?: ReactNode }>(child) && child.props.children && child.type !== 'code' && child.type !== 'pre') {
      return { ...child, props: { ...child.props, children: tintDialogue(child.props.children, characterName, pleasure, settings) } }
    }
    return child
  })
}

/** 角色回复的安全 Markdown：不渲染原始 HTML，并对引号内的角色台词作高光着色与 🔊 一键语音朗读。 */
export function ReplyMarkdown({ text, characterName, pleasure, settings }: { text: string; characterName?: string; pleasure?: number; settings?: AppSettings }) {
  const components: Components = {
    p: ({ children }) => <p className="mb-3 last:mb-0 leading-[1.82] text-foreground/92">{tintDialogue(children, characterName, pleasure, settings)}</p>,
    em: ({ children }) => <em className="italic text-amber-100/85">{children}</em>,
    strong: ({ children }) => <strong className="font-semibold text-foreground">{children}</strong>,
    ul: ({ children }) => <ul className="list-disc pl-5 mb-2.5 space-y-1">{tintDialogue(children, characterName, pleasure, settings)}</ul>,
    ol: ({ children }) => <ol className="list-decimal pl-5 mb-2.5 space-y-1">{tintDialogue(children, characterName, pleasure, settings)}</ol>,
    h1: ({ children }) => <p className="font-semibold mb-2 gold-text">{children}</p>,
    h2: ({ children }) => <p className="font-semibold mb-2 gold-text">{children}</p>,
    h3: ({ children }) => <p className="font-semibold mb-2 gold-text">{children}</p>,
    blockquote: ({ children }) => <blockquote className="border-l-2 border-primary/50 pl-3 text-foreground/85 mb-2.5 italic">{tintDialogue(children, characterName, pleasure, settings)}</blockquote>,
    code: ({ children }) => <code className="rounded bg-muted px-1 text-[0.9em]">{children}</code>,
    pre: ({ children }) => <pre className="whitespace-pre-wrap break-words mb-2">{children}</pre>,
    a: ({ children }) => <span className="underline">{children}</span>,
    img: ({ alt }) => <span>{alt}</span>,
    hr: () => <hr className="my-3 border-border/70" />,
  }

  return (
    <div className="text-foreground break-words [overflow-wrap:anywhere]">
      <ReactMarkdown skipHtml remarkPlugins={[remarkBreaks]} components={components}>{text}</ReactMarkdown>
    </div>
  )
}
