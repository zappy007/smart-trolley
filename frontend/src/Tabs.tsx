export default function Tabs({ at }: { at: 'move' | 'inbound' }) {
  return <div className="tabs"><a href="#move" className={at === 'move' ? 'on' : ''}>Outbound · record departure</a><a href="#inbound" className={at === 'inbound' ? 'on' : ''}>Inbound · receipt &amp; judgement</a></div>;
}
