import React, { useEffect } from 'react';
import { Shield, X } from 'lucide-react';
import type { HudState, UtilityId, WeaponId } from '../game/types';
import {
  PRICE_DEFUSE_KIT,
  PRICE_KEVLAR,
  PRICE_KEVLAR_HELMET,
  canBuyItem,
  getBuyItemPrice,
  type BuyItemId,
} from '../game/economy';
import { UTILITIES, UTILITY_ORDER, WEAPONS } from '../game/weapons';

interface BuyMenuModalProps {
  open: boolean;
  hud: HudState | null;
  buyError: string | null;
  onBuy: (item: BuyItemId) => void;
  onClose: () => void;
  onHover?: () => void;
}

export const BuyMenuModal: React.FC<BuyMenuModalProps> = ({
  open,
  hud,
  buyError,
  onBuy,
  onClose,
  onHover,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyB') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open || !hud) return null;

  const econState = {
    cash: hud.cash,
    armor: hud.armor,
    hasHelmet: hud.hasHelmet,
    hasDefuseKit: hud.hasDefuseKit,
    ownedWeapons: hud.ownedWeapons,
    utilities: hud.utilities,
  };

  const equipment: Array<{ id: BuyItemId; label: string; sub: string; price: number }> = [
    { id: 'kevlar', label: 'Kevlar Vest', sub: '100 Body Armor', price: PRICE_KEVLAR },
    {
      id: 'kevlar_helmet',
      label: 'Kevlar + Helmet',
      sub: 'Full Head & Torso',
      price: getBuyItemPrice('kevlar_helmet', econState) || PRICE_KEVLAR_HELMET,
    },
    ...(hud.playerTeam === 'beta'
      ? [{ id: 'defuse_kit' as BuyItemId, label: 'Defuse Kit', sub: '5s C4 Defusal', price: PRICE_DEFUSE_KIT }]
      : []),
  ];

  const primaryIds: WeaponId[] = ['smg', 'rifle', 'sniper'];
  const secondaryIds: WeaponId[] = ['pistol'];

  const renderCard = (
    id: BuyItemId,
    label: string,
    sub: string,
    owned = false,
  ) => {
    const check = canBuyItem(id, econState, hud.playerTeam);
    const disabled = !hud.inBuyZone || !check.ok;
    return (
      <button
        key={id}
        type="button"
        disabled={disabled}
        onMouseEnter={() => !disabled && onHover?.()}
        onClick={() => onBuy(id)}
        className={`w-full text-left px-3.5 py-3 border transition-all ${
          owned
            ? 'bg-[#1a1516]/95 border-[#D92626]/70 text-white'
            : disabled
              ? 'bg-[#0e1014]/65 border-white/8 text-[#6f747d] cursor-not-allowed'
              : 'bg-[#12151b]/95 border-white/14 hover:border-[#D92626] hover:bg-[#191d25] text-[#f4f1ea] cursor-pointer'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-display-tight text-lg font-bold tracking-wide uppercase">
            {label}
          </span>
          <span
            className={`font-mono text-xs tabular-nums ${
              owned
                ? 'text-[#f0c05e]'
                : check.ok && hud.inBuyZone
                  ? 'text-[#6bd98a]'
                  : 'text-[#8c5454]'
            }`}
          >
            {owned ? 'EQUIPPED' : `$${check.price}`}
          </span>
        </div>
        <div className="text-[11px] text-[#9b9e9f] mt-0.5 flex items-center justify-between">
          <span>{sub}</span>
          {!check.ok && !owned && check.reason && (
            <span className="text-[10px] font-mono text-[#a36363]">{check.reason}</span>
          )}
        </div>
      </button>
    );
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(6, 7, 10, 0.72)' }}
      data-ui="true"
      role="dialog"
      aria-modal="true"
      aria-label="Buy Menu"
    >
      <div className="w-full max-w-4xl tac-panel p-5 text-[#f4f1ea]">
        {/* Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-white/12">
          <div className="flex items-baseline gap-4">
            <h2 className="font-display-tight text-3xl font-extrabold uppercase tracking-wider">
              Loadout Requisition
            </h2>
            <span
              className={`font-mono text-xl font-bold tabular-nums ${
                hud.cash >= 2900 ? 'text-[#6bd98a]' : 'text-[#f2be4c]'
              }`}
            >
              ${hud.cash}
            </span>
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#9e9a92]">
              {hud.inBuyZone ? 'Buy Zone Active' : 'Outside Buy Zone'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Buy Menu"
            className="w-8 h-8 flex items-center justify-center border border-white/15 text-[#c9c3b8] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {buyError && (
          <div className="mt-3 px-3 py-1.5 text-xs font-mono bg-[#241315] border border-[#D92626]/60 text-[#f2a09a]">
            {buyError}
          </div>
        )}

        {/* CS2-Style 4-Column Requisition Grid */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-4">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#9e9a92] pb-1 border-b border-white/10">
              <Shield className="w-3.5 h-3.5 text-[#6ab6e8]" />
              Equipment
            </div>
            {equipment.map((eq) =>
              renderCard(
                eq.id,
                eq.label,
                eq.sub,
                eq.id === 'defuse_kit'
                  ? hud.hasDefuseKit
                  : eq.id === 'kevlar'
                    ? hud.armor >= 100
                    : hud.armor >= 100 && hud.hasHelmet,
              ),
            )}
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#9e9a92] pb-1 border-b border-white/10">
              Primary Rifles & SMG
            </div>
            {primaryIds.map((id) => {
              const w = WEAPONS[id];
              return renderCard(id, w.name, `${w.role} · +$${w.killReward}/kill`, hud.ownedWeapons.includes(id));
            })}
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#9e9a92] pb-1 border-b border-white/10">
              Sidearms
            </div>
            {secondaryIds.map((id) => {
              const w = WEAPONS[id];
              return renderCard(id, w.name, w.role, hud.ownedWeapons.includes(id));
            })}
          </div>

          <div className="space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#9e9a92] pb-1 border-b border-white/10">
              Tactical Utility
            </div>
            {UTILITY_ORDER.map((uId: UtilityId) => {
              const u = UTILITIES[uId];
              const count = hud.utilities[uId] || 0;
              return renderCard(uId, u.name, `${u.role} (${count}/${u.maxCarry})`, count >= u.maxCarry);
            })}
          </div>
        </div>

        <div className="flex items-center justify-between pt-4 mt-4 border-t border-white/10 text-[11px] font-mono text-[#9e9a92]">
          <span>Press [B] or [ESC] to close · [G] Drop active weapon · [4] Throw utility</span>
          <button
            type="button"
            onClick={onClose}
            className="tac-btn tac-btn-primary px-6 py-2 text-xs font-bold uppercase tracking-wider"
          >
            <span className="tac-btn-label">Resume Match</span>
          </button>
        </div>
      </div>
    </div>
  );
};
