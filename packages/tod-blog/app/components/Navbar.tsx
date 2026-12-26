import { FiGithub, FiLinkedin } from 'react-icons/fi';
import { MdArticle } from 'react-icons/md';
import { SiAboutdotme } from 'react-icons/si';

import NavbarComponent from '@/components/Navbar';

const TABS = [
  { name: '文章清單', link: '/articles/reflections', icon: MdArticle },
  { name: '關於我', link: '/cv', icon: SiAboutdotme },
];

const SOCIAL_MEDIAS = [
  { name: 'GitHub', link: 'https://github.com/ToDSung', icon: FiGithub },
  {
    name: 'LinkedIn',
    link: 'https://www.linkedin.com/in/tod-sung-982b30172/',
    icon: FiLinkedin,
  },
];

const Navbar = () => (
  <NavbarComponent
    title='ToD'
    tabs={TABS}
    socialMedias={SOCIAL_MEDIAS}
    className='bg-background'
  />
);

export default Navbar;
