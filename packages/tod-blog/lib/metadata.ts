import type { Metadata } from 'next';

interface ListMetadataOptions {
  title: string;
  description: string;
  path: string;
}

export const getListMetadata = ({
  title,
  description,
  path,
}: ListMetadataOptions): Metadata => ({
  title,
  description,
  alternates: { canonical: path },
  openGraph: { title, description, url: path, type: 'website' },
});
