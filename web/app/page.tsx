import { NowCard } from '@/components/convert/now-card';
import { ConverterCard } from '@/components/convert/converter-card';
import { MeetingFit } from '@/components/convert/meeting-fit';
import { WorkdayCard } from '@/components/convert/workday-card';

export default function ConvertPage() {
  return (
    <div className="grid gap-4 lg:grid-cols-12 lg:gap-6">
      <NowCard />
      <div className="lg:col-span-5"><ConverterCard /></div>
      <MeetingFit className="lg:col-span-7" />
      <WorkdayCard className="lg:col-span-12" />
    </div>
  );
}
