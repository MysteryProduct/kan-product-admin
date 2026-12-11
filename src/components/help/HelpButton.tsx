'use client';

import { HELP_BUTTON_ID, useHelp } from '@/contexts/HelpContext';
import { HelpIcon } from './manual-ui';

/** "วิธีใช้" in the header, only on pages that have a guide. */
export default function HelpButton() {
  const help = useHelp();
  if (!help?.guide) return null;
  return (
    <button
      id={HELP_BUTTON_ID}
      type="button"
      className="ka-btn ka-btn--ghost ka-help-btn"
      aria-label="วิธีใช้"
      aria-expanded={help.open}
      aria-controls={help.open ? 'ka-help-panel' : undefined}
      onClick={help.toggle}
    >
      <HelpIcon name="help" />
      <span className="ka-help-btn__label">วิธีใช้</span>
    </button>
  );
}
