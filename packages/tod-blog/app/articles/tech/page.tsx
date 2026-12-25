import SectionPage, {
  getSectionMetadata,
} from '@/app/articles/components/SectionPage';

const SECTION_ID = 'tech';

export const metadata = getSectionMetadata(SECTION_ID);

const TechPage = () => <SectionPage id={SECTION_ID} />;

export default TechPage;
