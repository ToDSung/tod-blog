export interface LoraNameProps {
  lora: string;
}

/** Long names wrap, because the end often tells two files apart. */
const LoraName = ({ lora }: LoraNameProps) => {
  const nameStart = Math.max(lora.lastIndexOf('/'), lora.lastIndexOf('\\')) + 1;

  return (
    <span className='block min-w-0 font-mono wrap-anywhere'>
      {nameStart > 0 && (
        <span className='block text-xs text-muted-foreground'>
          {lora.slice(0, nameStart)}
        </span>
      )}
      <span className='block text-[0.8rem]'>{lora.slice(nameStart)}</span>
    </span>
  );
};

export default LoraName;
