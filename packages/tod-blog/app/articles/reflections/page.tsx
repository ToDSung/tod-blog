import SectionPage, {
  getSectionMetadata,
} from '@/app/articles/components/SectionPage';

const SECTION_ID = 'reflections';

export const metadata = getSectionMetadata(SECTION_ID);

const ReflectionsPage = () => <SectionPage id={SECTION_ID} />;

export default ReflectionsPage;
