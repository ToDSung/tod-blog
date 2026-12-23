import ThemeToggle from '@tod-workspace/ui/theme/ThemeToggle';
import Link from 'next/link';

import type { IconType } from 'react-icons/lib';

interface IconLink {
  name: string;
  link: string;
  icon: IconType;
}

type NavbarProps = {
  title: string;
  tabs: IconLink[];
  socialMedias: IconLink[];
  className?: string;
};

const MainSide = ({ title, tabs }: { title: string; tabs: IconLink[] }) => (
  <div className='flex flex-wrap items-center gap-6'>
    <Link href='/' className='cursor-pointer text-2xl font-bold'>
      {title}
    </Link>
    <div className='my-0 hidden text-xl sm:flex'>
      <div className='flex gap-4'>
        {tabs.map(({ name, link }) => (
          <Link href={link} key={name} className='cursor-pointer'>
            {name}
          </Link>
        ))}
      </div>
    </div>
  </div>
);

const IconSide = ({
  tabs,
  socialMedias,
}: {
  tabs: IconLink[];
  socialMedias: IconLink[];
}) => (
  <div className='flex items-center gap-4'>
    {tabs.map(({ name, link, icon: Icon }) => (
      <Link href={link} key={link} aria-label={name} className='sm:hidden'>
        <Icon className='block text-2xl' />
      </Link>
    ))}
    {socialMedias.map(({ name, link, icon: Icon }) => (
      <a
        href={link}
        key={link}
        aria-label={name}
        target='_blank'
        rel='noopener noreferrer'
      >
        <Icon className='text-2xl' />
      </a>
    ))}
    <ThemeToggle />
  </div>
);

const Navbar = ({
  title,
  tabs = [],
  socialMedias = [],
  className = '',
}: NavbarProps) => {
  return (
    <>
      <nav
        className={`
        fixed z-10 flex min-h-[3.25rem] w-screen justify-center border-b-2 ${className}
      `}
      >
        <div className='flex w-[80vw] max-w-screen-xl flex-wrap items-center justify-between sm:flex-row'>
          <MainSide title={title} tabs={tabs} />
          <IconSide tabs={tabs} socialMedias={socialMedias} />
        </div>
      </nav>
    </>
  );
};

export default Navbar;
