import Link from 'next/link';

interface BackLinkProps {
  href: string;
  title: string;
}

const BackLink = ({ href, title }: BackLinkProps) => (
  <Link
    className='inline-block rounded-sm py-0.5 text-sm text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring'
    href={href}
  >
    ← 回{title}
  </Link>
);

export default BackLink;
