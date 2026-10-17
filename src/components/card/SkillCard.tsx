import Image from 'next/image';
export default function SkillCard({ icon, name }: { icon: string; name: string }) {
  return (
    <div className="group rounded-xl border-none p-5 text-center shadow-none transition-all duration-200 ease-linear hover:scale-110 hover:drop-shadow-xl">
      <div className="flex flex-col items-center gap-2">
        <div className="flex h-16 w-16 items-center justify-center">
          <Image 
            src={icon} 
            alt={name} 
            width={64}
            height={64}
            className="object-contain"
            loading="lazy"
            sizes="64px"
          />
        </div>
        <p className="tracking-wider  ">{name}</p>
      </div>
    </div>
  );
}
