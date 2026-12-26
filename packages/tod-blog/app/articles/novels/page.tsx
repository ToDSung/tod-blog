import Card, {
  CardContent,
  CardHeader,
} from '@tod-workspace/ui/components/Card';
import Link from 'next/link';

import SectionTabs from '@/components/SectionTabs';
import { getChapterPath } from '@/lib/chapters';
import { getListMetadata } from '@/lib/metadata';
import { NOVELS_SECTION, getNovels } from '@/lib/novels';
import { getSectionTabs } from '@/lib/sections';

export const generateMetadata = () =>
  getListMetadata({
    title: NOVELS_SECTION.title,
    description: `Tod Sung 的${NOVELS_SECTION.title}，共 ${getNovels().length} 本`,
    path: NOVELS_SECTION.path,
  });

const NovelsPage = () => {
  const novels = getNovels();

  return (
    <>
      <SectionTabs currentId={NOVELS_SECTION.id} sections={getSectionTabs()} />
      <div className='mt-10 flex items-baseline gap-4'>
        <h1 className='text-4xl font-bold'>{NOVELS_SECTION.title}</h1>
        <p className='text-muted-foreground'>{novels.length} 本</p>
      </div>
      <ul className='mt-6 grid gap-6 md:grid-cols-2'>
        {novels.map(({ slug, path, title, description, chapters }) => (
          <li key={slug}>
            <Card className='relative h-full gap-3 py-6'>
              <CardHeader className='px-6'>
                <h2 className='text-2xl font-bold'>
                  <Link
                    className='rounded-sm underline-offset-4 outline-none after:absolute after:inset-0 hover:underline focus-visible:ring-2 focus-visible:ring-ring'
                    href={path}
                  >
                    {title}
                  </Link>
                </h2>
              </CardHeader>
              <CardContent className='flex-1 px-6 text-base leading-relaxed text-muted-foreground'>
                <p>{description}</p>
              </CardContent>
              <div className='flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 px-6'>
                <p className='text-muted-foreground'>
                  連載中，{chapters.length} 章
                </p>
                <Link
                  className='relative rounded-sm py-0.5 underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring'
                  href={getChapterPath(path, 1)}
                >
                  從第 1 章開始
                </Link>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
};

export default NovelsPage;
