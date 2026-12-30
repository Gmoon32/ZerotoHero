import type { Flashcard } from '@zerotohero/shared'
import { Icon } from './components'
import { useId } from 'react'
import type { Ref } from 'react'

export type DepartingCard = {
  card: Flashcard
  kind: 'known' | 'learning' | null
  dir: 1 | -1
  transform?: string
  flipped: boolean
  frontSide: 'term' | 'definition'
}

function CardSurface({
  card,
  flipped,
  frontSide,
  onFlip,
  ghost = false,
  rotorRef,
  frozenTransform,
}: {
  card: Flashcard
  flipped: boolean
  frontSide: 'term' | 'definition'
  onFlip?: () => void
  ghost?: boolean
  rotorRef?: Ref<HTMLSpanElement>
  frozenTransform?: string
}) {
  const descriptionId = useId()
  const faces = [
    {
      back: false,
      text: frontSide === 'term' ? card.term : card.definition,
      label: frontSide === 'term' ? 'THUẬT NGỮ' : 'ĐỊNH NGHĨA',
    },
    {
      back: true,
      text: frontSide === 'term' ? card.definition : card.term,
      label: frontSide === 'term' ? 'ĐỊNH NGHĨA' : 'THUẬT NGỮ',
    },
  ]
  return (
    <button
      type="button"
      className={`paper-flip ${flipped ? 'is-flipped' : ''}`}
      onClick={onFlip}
      aria-label="Lật thẻ"
      aria-pressed={flipped}
      aria-describedby={`${descriptionId}-${flipped ? 'back' : 'front'}`}
      disabled={ghost}
      tabIndex={ghost ? -1 : 0}
    >
      <span
        className="paper-flip-stage flash-paper"
        ref={rotorRef}
        style={frozenTransform ? { transform: frozenTransform } : undefined}
      >
        {faces.map((face) => (
          <span
            key={face.back ? 'back' : 'front'}
            className={`paper-face ${face.back ? 'paper-back' : 'paper-front'}`}
            aria-hidden={face.back !== flipped}
          >
            <span className="paper-face-label eyebrow">{face.label}</span>
            <span
              className="paper-face-copy"
              id={`${descriptionId}-${face.back ? 'back' : 'front'}`}
            >
              {face.text}
            </span>
            {card.imageUrl && (
              <img
                className="paper-face-image"
                src={card.imageUrl}
                alt="Minh họa"
              />
            )}
            <span className="paper-face-hint">
              <Icon name="refresh" className="flip-hint-glyph" /> Chạm hoặc nhấn
              Space để lật thẻ
            </span>
          </span>
        ))}
      </span>
    </button>
  )
}

export default function FlashcardDeck({
  card,
  cardKey,
  flipped,
  frontSide,
  onFlip,
  departing,
  rotorRef,
}: {
  card: Flashcard
  cardKey: string
  flipped: boolean
  frontSide: 'term' | 'definition'
  onFlip: () => void
  departing: DepartingCard | null
  rotorRef: Ref<HTMLSpanElement>
}) {
  return (
    <div className="flash-deck">
      <div className="flash-current animate-flash-arrive" key={cardKey}>
        <CardSurface
          card={card}
          flipped={flipped}
          frontSide={frontSide}
          onFlip={onFlip}
          rotorRef={rotorRef}
        />
      </div>
      {departing && (
        <div
          key={`${departing.card.termId ?? departing.card.term}-${departing.dir}-${departing.flipped}`}
          className={`flash-ghost ${departing.dir === 1 ? 'animate-flash-release-right' : 'animate-flash-release-left'} ${departing.kind ? 'release-' + departing.kind : ''}`}
          aria-hidden="true"
        >
          <CardSurface
            card={departing.card}
            flipped={departing.flipped}
            frontSide={departing.frontSide}
            ghost
            frozenTransform={departing.transform}
          />
        </div>
      )}
    </div>
  )
}
