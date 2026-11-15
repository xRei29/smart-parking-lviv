import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatUah } from "../plan/format";
import { Button } from "../ui/Button";
import type { PayTarget } from "./accountApi";
import { PaymentDialog } from "./PaymentDialog";

/** The "Pay" button of a session or a fine: it opens the payment window. */
export function PayButton({ target, amountUah }: { target: PayTarget; amountUah: number }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button className="mt-2 w-full" onClick={() => setOpen(true)}>
        {t("payments.pay", { amount: formatUah(amountUah) })}
      </Button>
      {open && (
        <PaymentDialog target={target} amountUah={amountUah} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
