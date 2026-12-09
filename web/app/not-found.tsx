import Link from 'next/link';

export default function NotFound() {
  return (
    <section className="card mx-auto max-w-md text-center">
      <h1 className="card-title mb-2">Page not found</h1>
      <p className="mb-4 text-sm muted">That page doesn’t exist in TimeBridge.</p>
      <Link href="/" className="btn btn-primary">Go to the converter</Link>
    </section>
  );
}
