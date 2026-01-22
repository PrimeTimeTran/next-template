export function ColorCard({
  bg,
  name,
  text,
  border,
}: {
  bg: string
  name: string
  text: string
  border?: string
}) {
  return (
    <div
      className={`rounded-lg overflow-hidden border ${border ? `border-outline-variant` : 'border-transparent'}`}
    >
      <div className={`h-24 ${bg} flex items-center justify-center`}>
        <span className={`${text} text-xs font-medium`}>{bg}</span>
      </div>
      <div className='p-3 bg-surface'>
        <p className='text-sm font-medium'>{name}</p>
      </div>
    </div>
  )
}
