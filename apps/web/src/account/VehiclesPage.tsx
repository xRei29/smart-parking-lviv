import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { activateVehicle, addVehicle, fetchVehicles } from "./accountApi";
import { errorKey } from "./errors";
import { LoginGate } from "./LoginGate";

function VehiclesContent() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const plateId = useId();
  const [plate, setPlate] = useState("");

  const vehicles = useQuery({ queryKey: ["vehicles"], queryFn: fetchVehicles });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["vehicles"] });

  const add = useMutation({
    mutationFn: () => addVehicle(plate),
    onSuccess: async () => {
      setPlate("");
      await refresh();
    },
  });
  const activate = useMutation({ mutationFn: activateVehicle, onSuccess: refresh });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (plate.trim()) add.mutate();
  };

  return (
    <>
      <h2 className="mb-2 text-sm font-semibold">{t("vehicles.title")}</h2>

      {vehicles.isPending && <p className="text-sm text-ink-muted">{t("account.loading")}</p>}
      {vehicles.isError && (
        <div
          role="alert"
          className="rounded-card bg-warning-bg px-3 py-2 text-sm text-warning-text"
        >
          <p>{t("account.loadError")}</p>
          <button
            type="button"
            onClick={() => void vehicles.refetch()}
            className="mt-2 rounded-card border border-line px-4 font-medium"
          >
            {t("account.retry")}
          </button>
        </div>
      )}
      {vehicles.data && vehicles.data.length === 0 && (
        <p className="mb-3 text-sm text-ink-muted">{t("vehicles.empty")}</p>
      )}
      {vehicles.data && vehicles.data.length > 0 && (
        <>
          <ul className="mb-2 space-y-2">
            {vehicles.data.map((vehicle) => (
              <li
                key={vehicle.id}
                className={`flex items-center justify-between gap-2 rounded-card border p-3 ${
                  vehicle.active ? "border-2 border-accent" : "border-line"
                }`}
              >
                <span className="text-lg font-bold tracking-wide">{vehicle.plate}</span>
                {vehicle.active ? (
                  <span className="text-sm font-medium">{t("vehicles.active")}</span>
                ) : (
                  <button
                    type="button"
                    disabled={activate.isPending}
                    onClick={() => activate.mutate(vehicle.id)}
                    className="rounded-card border border-line px-3 text-sm"
                  >
                    {t("vehicles.makeActive")}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p className="mb-3 text-xs text-ink-muted">{t("vehicles.activeHint")}</p>
        </>
      )}
      {activate.isError && (
        <p role="alert" className="mb-2 text-sm text-warning-text">
          {t(errorKey(activate.error))}
        </p>
      )}

      <form onSubmit={submit} className="mt-3">
        <label htmlFor={plateId} className="mb-1 block text-sm font-semibold">
          {t("vehicles.plate")}
        </label>
        <input
          id={plateId}
          value={plate}
          onChange={(event) => setPlate(event.target.value)}
          placeholder={t("vehicles.platePlaceholder")}
          autoComplete="off"
          autoCapitalize="characters"
          maxLength={20}
          className="min-h-11 w-full rounded-card border border-line bg-surface px-3 text-base uppercase text-ink"
        />
        {add.isError && (
          <p role="alert" className="mt-1 text-sm text-warning-text">
            {t(errorKey(add.error))}
          </p>
        )}
        <button
          type="submit"
          disabled={add.isPending || !plate.trim()}
          className="mt-2 w-full rounded-card bg-accent px-4 font-semibold text-surface disabled:opacity-50"
        >
          {add.isPending ? t("vehicles.adding") : t("vehicles.add")}
        </button>
      </form>
    </>
  );
}

export function VehiclesPage() {
  return (
    <LoginGate>
      <VehiclesContent />
    </LoginGate>
  );
}
