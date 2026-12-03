import { useState, useCallback } from 'react';
import {
  PlatformFilter,
  InventoryFilter,
  GroupFilter,
  SecurityFilter,
  HealthFilter,
  GoogleCapFilter,
  ChatGptCapFilter,
  TimeFilter,
  SubscriptionFilter,
  SortOption,
} from '../types';
import { isValidSortOption } from '../services/accountSort';
import { isKeyVaultEmbedded } from '../rpc';
import { useDebounce } from './useDebounce';

const SORT_STORAGE_KEY = 'ag_sort_by';

// Hierarchical Orthogonal Classification & Filter System:
// Tier 1 (Primary Classifications): Platform + Standalone Inventory Classification (库存分类, multi-select)
// Tier 2 (Secondary Attributes): Group + Security + Health + Platform AI/Cloud Capabilities (multi-select)
export function useFilters() {
  const embedded = isKeyVaultEmbedded();
  const [rawSearchQuery, setRawSearchQuery] = useState('');
  const searchQuery = useDebounce(rawSearchQuery, 200);
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>(embedded ? 'google' : 'all');
  const [inventoryFilter, setInventoryFilter] = useState<InventoryFilter>([]);
  const [groupFilter, setGroupFilter] = useState<GroupFilter>([]); // [] = all; elements: '_ungrouped' | groupName
  const [securityFilter, setSecurityFilter] = useState<SecurityFilter>([]);
  const [healthFilter, setHealthFilter] = useState<HealthFilter>([]);
  const [runningOnly, setRunningOnly] = useState<boolean>(false);
  const [googleCapFilter, setGoogleCapFilter] = useState<GoogleCapFilter>([]);
  const [chatGptCapFilter, setChatGptCapFilter] = useState<ChatGptCapFilter>([]);
  const [timeFilter, setTimeFilter] = useState<TimeFilter>('all');
  const [subscriptionFilter, setSubscriptionFilter] = useState<SubscriptionFilter>([]);
  const [sortBy, setSortByState] = useState<SortOption>(() => {
    try {
      const saved = localStorage.getItem(SORT_STORAGE_KEY);
      return isValidSortOption(saved) ? saved : 'newest';
    } catch {
      return 'newest';
    }
  });
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const setSortBy = useCallback((nextSort: SortOption) => {
    setSortByState(nextSort);
    try {
      localStorage.setItem(SORT_STORAGE_KEY, nextSort);
    } catch {
      // ignore
    }
  }, []);

  const hasAnyActiveFilter =
    (!embedded && platformFilter !== 'all') ||
    inventoryFilter.length > 0 ||
    groupFilter.length > 0 ||
    securityFilter.length > 0 ||
    healthFilter.length > 0 ||
    timeFilter !== 'all' ||
    subscriptionFilter.length > 0 ||
    sortBy !== 'newest' ||
    runningOnly ||
    googleCapFilter.length > 0 ||
    chatGptCapFilter.length > 0 ||
    Boolean(rawSearchQuery.trim());

  const resetFilters = () => {
    setPlatformFilter(embedded ? 'google' : 'all');
    setInventoryFilter([]);
    setGroupFilter([]);
    setSecurityFilter([]);
    setHealthFilter([]);
    setTimeFilter('all');
    setSubscriptionFilter([]);
    setSortBy('newest');
    setRunningOnly(false);
    setGoogleCapFilter([]);
    setChatGptCapFilter([]);
    setRawSearchQuery('');
  };

  return {
    rawSearchQuery, setRawSearchQuery, searchQuery,
    platformFilter, setPlatformFilter,
    inventoryFilter, setInventoryFilter,
    groupFilter, setGroupFilter,
    securityFilter, setSecurityFilter,
    healthFilter, setHealthFilter,
    runningOnly, setRunningOnly,
    googleCapFilter, setGoogleCapFilter,
    chatGptCapFilter, setChatGptCapFilter,
    timeFilter, setTimeFilter,
    subscriptionFilter, setSubscriptionFilter,
    sortBy, setSortBy,
    mobileFiltersOpen, setMobileFiltersOpen,
    hasAnyActiveFilter,
    resetFilters,
  };
}
