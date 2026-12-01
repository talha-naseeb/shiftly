import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  createPerformanceGoalInBackend,
  fetchMyEvaluationsFromBackend,
  fetchMyFeedbackRequestsFromBackend,
  fetchPerformanceCyclesFromBackend,
  fetchPerformanceGoalsFromBackend,
  submitFeedbackToBackend,
  submitSelfEvaluationToBackend,
  updatePerformanceGoalProgressInBackend,
  type MyFeedbackRequest,
  type MyPerformanceEvaluation,
  type PerformanceCycleSummary,
  type PerformanceGoalItem,
} from '../services/backendApi';
import { showError, showSuccess } from '../services/toastBus';
import { ThemeColors } from '../theme/colors';
import { AppLanguage, rtlRow, rtlText } from '../theme/typography';

interface PerformanceScreenProps {
  colors: ThemeColors;
  lang: AppLanguage;
  token?: string;
  currentUserId?: string;
  onBack: () => void;
}

const RATING_VALUES = [1, 2, 3, 4, 5];

function RatingPicker({
  colors,
  value,
  onChange,
}: {
  colors: ThemeColors;
  value: number;
  onChange: (next: number) => void;
}) {
  return (
    <View style={styles.ratingRow}>
      {RATING_VALUES.map((n) => {
        const active = value === n;
        return (
          <TouchableOpacity
            key={n}
            onPress={() => onChange(n)}
            style={[
              styles.ratingChip,
              {
                borderColor: active ? colors.primary : colors.border,
                backgroundColor: active ? colors.primary : colors.surface,
              },
            ]}
            accessibilityLabel={`Rating ${n}`}
          >
            <Text
              style={{
                color: active ? colors.textOnPrimary : colors.textPrimary,
                fontWeight: '700',
              }}
            >
              {n}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export const PerformanceScreen: React.FC<PerformanceScreenProps> = ({
  colors,
  lang,
  token,
  currentUserId,
  onBack,
}) => {
  const isRTL = lang === 'ar';
  const tx = (en: string, ar: string) => (isRTL ? ar : en);

  const [loading, setLoading] = useState(true);
  const [cycles, setCycles] = useState<PerformanceCycleSummary[]>([]);
  const [evaluations, setEvaluations] = useState<Record<string, MyPerformanceEvaluation>>({});
  const [goals, setGoals] = useState<PerformanceGoalItem[]>([]);
  const [feedbackRequests, setFeedbackRequests] = useState<MyFeedbackRequest[]>([]);

  const [selfDrafts, setSelfDrafts] = useState<Record<string, { rating: number; comments: string }>>({});
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, { rating: number; comments: string }>>({});
  const [progressDrafts, setProgressDrafts] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newGoalPeriod, setNewGoalPeriod] = useState('');
  const [newGoalTarget, setNewGoalTarget] = useState('');

  const load = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [cycleRows, goalRows, requestRows] = await Promise.all([
        fetchPerformanceCyclesFromBackend(token),
        fetchPerformanceGoalsFromBackend(token),
        fetchMyFeedbackRequestsFromBackend(token),
      ]);
      setCycles(cycleRows);
      setGoals(goalRows);
      setFeedbackRequests(requestRows);

      const evalMap: Record<string, MyPerformanceEvaluation> = {};
      const draftMap: Record<string, { rating: number; comments: string }> = {};
      await Promise.all(
        cycleRows.map(async (cycle) => {
          try {
            const rows = await fetchMyEvaluationsFromBackend(token, cycle.id);
            // Managers also receive their reports' rows from this endpoint;
            // the screen only ever shows the signed-in user's own row.
            const mine = currentUserId
              ? rows.find((row) => row.userId === currentUserId)
              : rows[0];
            if (mine) {
              evalMap[cycle.id] = mine;
              draftMap[cycle.id] = {
                rating: mine.selfRating ?? 0,
                comments: mine.selfComments ?? '',
              };
            }
          } catch {
            // A cycle the user is not part of simply has no evaluation row.
          }
        }),
      );
      setEvaluations(evalMap);
      setSelfDrafts((prev) => ({ ...draftMap, ...prev }));
    } catch (error: any) {
      showError(error?.message || tx('Could not load performance data.', 'تعذر تحميل بيانات الأداء.'));
    } finally {
      setLoading(false);
    }
  }, [token, currentUserId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSubmitSelfReview = async (cycle: PerformanceCycleSummary) => {
    if (!token) return;
    const draft = selfDrafts[cycle.id] ?? { rating: 0, comments: '' };
    if (!draft.rating) {
      showError(tx('Pick a rating from 1 to 5 first.', 'اختر تقييمًا من 1 إلى 5 أولًا.'));
      return;
    }
    setBusyKey(`self-${cycle.id}`);
    try {
      const saved = await submitSelfEvaluationToBackend(token, cycle.id, {
        rating: draft.rating,
        comments: draft.comments || undefined,
      });
      setEvaluations((prev) => ({ ...prev, [cycle.id]: saved }));
      showSuccess(tx('Self-review submitted.', 'تم إرسال التقييم الذاتي.'));
    } catch (error: any) {
      showError(error?.message || tx('Could not submit your self-review.', 'تعذر إرسال التقييم الذاتي.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateGoal = async () => {
    if (!token || !currentUserId) return;
    if (!newGoalTitle.trim() || !newGoalPeriod.trim()) {
      showError(tx('Goal title and period are required.', 'عنوان الهدف والفترة مطلوبان.'));
      return;
    }
    setBusyKey('create-goal');
    try {
      const created = await createPerformanceGoalInBackend(token, {
        level: 'INDIVIDUAL',
        title: newGoalTitle.trim(),
        period: newGoalPeriod.trim(),
        ownerUserId: currentUserId,
        targetValue: newGoalTarget ? Number(newGoalTarget) : undefined,
      });
      setGoals((prev) => [created, ...prev]);
      setNewGoalTitle('');
      setNewGoalPeriod('');
      setNewGoalTarget('');
      showSuccess(tx('Goal added.', 'تمت إضافة الهدف.'));
    } catch (error: any) {
      showError(error?.message || tx('Could not add the goal.', 'تعذر إضافة الهدف.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveProgress = async (goal: PerformanceGoalItem) => {
    if (!token) return;
    const raw = progressDrafts[goal.id];
    if (raw === undefined || raw === '') return;
    setBusyKey(`progress-${goal.id}`);
    try {
      const updated = await updatePerformanceGoalProgressInBackend(token, goal.id, {
        currentValue: Number(raw),
      });
      setGoals((prev) => prev.map((g) => (g.id === goal.id ? updated : g)));
      showSuccess(tx('Progress saved.', 'تم حفظ التقدم.'));
    } catch (error: any) {
      showError(error?.message || tx('Could not save progress.', 'تعذر حفظ التقدم.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleSubmitFeedback = async (request: MyFeedbackRequest) => {
    if (!token) return;
    const draft = feedbackDrafts[request.id] ?? { rating: 0, comments: '' };
    if (!draft.rating) {
      showError(tx('Pick a rating from 1 to 5 first.', 'اختر تقييمًا من 1 إلى 5 أولًا.'));
      return;
    }
    setBusyKey(`feedback-${request.id}`);
    try {
      const saved = await submitFeedbackToBackend(token, request.id, {
        rating: draft.rating,
        comments: draft.comments || undefined,
      });
      setFeedbackRequests((prev) => prev.map((r) => (r.id === request.id ? saved : r)));
      showSuccess(tx('Feedback submitted. Thank you.', 'تم إرسال التقييم. شكرًا لك.'));
    } catch (error: any) {
      showError(error?.message || tx('Could not submit feedback.', 'تعذر إرسال التقييم.'));
    } finally {
      setBusyKey(null);
    }
  };

  const cardStyle = {
    backgroundColor: colors.surface,
    borderColor: colors.border,
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.topRow, rtlRow(isRTL)]}>
        <TouchableOpacity
          style={[styles.circleBackButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={onBack}
          accessibilityLabel={tx('Back', 'رجوع')}
        >
          <Feather name={isRTL ? 'chevron-right' : 'chevron-left'} size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: colors.textPrimary }, rtlText(isRTL)]}>
            {tx('Performance', 'الأداء')}
          </Text>
          <Text style={[styles.subtitle, { color: colors.textMuted }, rtlText(isRTL)]}>
            {tx('My goals, self-review and results', 'أهدافي وتقييمي الذاتي ونتائجي')}
          </Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {/* -------------------------------------------------- cycles */}
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }, rtlText(isRTL)]}>
            {tx('Review cycles', 'دورات التقييم')}
          </Text>
          {cycles.length === 0 ? (
            <View style={[styles.card, cardStyle]}>
              <Text style={[{ color: colors.textSecondary }, rtlText(isRTL)]}>
                {tx('No review cycles yet. HR will open one when the review season starts.', 'لا توجد دورات تقييم بعد. ستفتح الموارد البشرية دورة عند بدء موسم التقييم.')}
              </Text>
            </View>
          ) : (
            cycles.map((cycle) => {
              const evaluation = evaluations[cycle.id];
              const draft = selfDrafts[cycle.id] ?? { rating: 0, comments: '' };
              return (
                <View key={cycle.id} style={[styles.card, cardStyle]}>
                  <View style={[styles.rowBetween, rtlRow(isRTL)]}>
                    <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{cycle.name}</Text>
                    <View style={[styles.statusPill, { backgroundColor: colors.primarySoft }]}>
                      <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700' }}>
                        {cycle.status}
                      </Text>
                    </View>
                  </View>

                  {cycle.status === 'SELF_REVIEW' && (
                    <View style={styles.block}>
                      <Text style={[{ color: colors.textSecondary }, rtlText(isRTL)]}>
                        {evaluation?.selfSubmittedAt
                          ? tx('Your self-review is in. You can update it while this stage is open.', 'تم إرسال تقييمك الذاتي. يمكنك تحديثه ما دامت هذه المرحلة مفتوحة.')
                          : tx('Self-review is open — rate your period and add a comment.', 'التقييم الذاتي مفتوح — قيّم فترتك وأضف تعليقًا.')}
                      </Text>
                      <RatingPicker
                        colors={colors}
                        value={draft.rating}
                        onChange={(rating) =>
                          setSelfDrafts((prev) => ({ ...prev, [cycle.id]: { ...draft, rating } }))
                        }
                      />
                      <TextInput
                        style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.surfaceSubtle }]}
                        placeholder={tx('What did you deliver this period?', 'ما الذي أنجزته في هذه الفترة؟')}
                        placeholderTextColor={colors.textMuted}
                        value={draft.comments}
                        onChangeText={(comments) =>
                          setSelfDrafts((prev) => ({ ...prev, [cycle.id]: { ...draft, comments } }))
                        }
                        multiline
                      />
                      <TouchableOpacity
                        style={[styles.primaryButton, { backgroundColor: colors.primary }]}
                        onPress={() => void handleSubmitSelfReview(cycle)}
                        disabled={busyKey === `self-${cycle.id}`}
                      >
                        <Text style={{ color: colors.textOnPrimary, fontWeight: '700' }}>
                          {busyKey === `self-${cycle.id}`
                            ? tx('Saving…', 'جارٍ الحفظ…')
                            : tx('Submit self-review', 'إرسال التقييم الذاتي')}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {cycle.status !== 'SELF_REVIEW' &&
                    evaluation?.resultsReleased && (
                      <View style={styles.block}>
                        <Text style={[{ color: colors.textSecondary }, rtlText(isRTL)]}>
                          {tx('Manager rating', 'تقييم المدير')}:{' '}
                          <Text style={{ fontWeight: '700', color: colors.textPrimary }}>
                            {evaluation.managerRating ?? '—'} / 5
                          </Text>
                        </Text>
                        {!!evaluation.managerComments && (
                          <Text style={[{ color: colors.textSecondary }, rtlText(isRTL)]}>
                            “{evaluation.managerComments}”
                          </Text>
                        )}
                        <Text style={[{ color: colors.textSecondary }, rtlText(isRTL)]}>
                          {tx('Final rating', 'التقييم النهائي')}:{' '}
                          <Text style={{ fontWeight: '700', color: colors.textPrimary }}>
                            {evaluation.finalRating ?? '—'} / 5
                          </Text>
                        </Text>
                        {!!evaluation.finalComments && (
                          <Text style={[{ color: colors.textSecondary }, rtlText(isRTL)]}>
                            “{evaluation.finalComments}”
                          </Text>
                        )}
                      </View>
                    )}

                  {cycle.status !== 'SELF_REVIEW' && !evaluation?.resultsReleased && (
                    <Text style={[{ color: colors.textMuted, marginTop: 8 }, rtlText(isRTL)]}>
                      {tx('Your results are published here once HR releases them after calibration.', 'تُنشر نتائجك هنا بعد أن تصدرها الموارد البشرية عقب المعايرة.')}
                    </Text>
                  )}
                </View>
              );
            })
          )}

          {/* --------------------------------------------------- goals */}
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }, rtlText(isRTL)]}>
            {tx('Goals', 'الأهداف')}
          </Text>
          <View style={[styles.card, cardStyle]}>
            <TextInput
              style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.surfaceSubtle }]}
              placeholder={tx('New goal title', 'عنوان هدف جديد')}
              placeholderTextColor={colors.textMuted}
              value={newGoalTitle}
              onChangeText={setNewGoalTitle}
            />
            <View style={[styles.rowBetween, rtlRow(isRTL)]}>
              <TextInput
                style={[styles.input, styles.flexInput, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.surfaceSubtle }]}
                placeholder={tx('Period (e.g. 2026-Q1)', 'الفترة (مثال 2026-Q1)')}
                placeholderTextColor={colors.textMuted}
                value={newGoalPeriod}
                onChangeText={setNewGoalPeriod}
              />
              <TextInput
                style={[styles.input, styles.targetInput, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.surfaceSubtle }]}
                placeholder={tx('Target', 'الهدف الرقمي')}
                placeholderTextColor={colors.textMuted}
                value={newGoalTarget}
                onChangeText={setNewGoalTarget}
                keyboardType="numeric"
              />
            </View>
            <TouchableOpacity
              style={[styles.primaryButton, { backgroundColor: colors.primary }]}
              onPress={() => void handleCreateGoal()}
              disabled={busyKey === 'create-goal'}
            >
              <Text style={{ color: colors.textOnPrimary, fontWeight: '700' }}>
                {tx('Add my goal', 'إضافة هدفي')}
              </Text>
            </TouchableOpacity>
          </View>

          {goals.map((goal) => {
            const isMine = goal.level === 'INDIVIDUAL' && goal.ownerUserId === currentUserId;
            return (
              <View key={goal.id} style={[styles.card, cardStyle]}>
                <View style={[styles.rowBetween, rtlRow(isRTL)]}>
                  <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>{goal.title}</Text>
                  <View style={[styles.statusPill, { backgroundColor: colors.secondarySoft }]}>
                    <Text style={{ color: colors.secondary, fontSize: 11, fontWeight: '700' }}>
                      {goal.level}
                    </Text>
                  </View>
                </View>
                <Text style={[{ color: colors.textMuted, marginTop: 4 }, rtlText(isRTL)]}>
                  {goal.period}
                  {goal.targetValue !== null
                    ? ` · ${goal.currentValue ?? 0} / ${goal.targetValue}${goal.unit ?? ''}`
                    : ''}
                  {goal.target ? ` · ${goal.target}` : ''}
                </Text>
                {isMine && goal.targetValue !== null && (
                  <View style={[styles.rowBetween, rtlRow(isRTL), { marginTop: 10 }]}>
                    <TextInput
                      style={[styles.input, styles.targetInput, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.surfaceSubtle }]}
                      placeholder={tx('Progress', 'التقدم')}
                      placeholderTextColor={colors.textMuted}
                      value={progressDrafts[goal.id] ?? String(goal.currentValue ?? '')}
                      onChangeText={(value) =>
                        setProgressDrafts((prev) => ({ ...prev, [goal.id]: value }))
                      }
                      keyboardType="numeric"
                    />
                    <TouchableOpacity
                      style={[styles.smallButton, { backgroundColor: colors.primary }]}
                      onPress={() => void handleSaveProgress(goal)}
                      disabled={busyKey === `progress-${goal.id}`}
                    >
                      <Text style={{ color: colors.textOnPrimary, fontWeight: '700', fontSize: 12 }}>
                        {tx('Save', 'حفظ')}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })}

          {/* ---------------------------------------------- 360 feedback */}
          {feedbackRequests.length > 0 && (
            <>
              <Text style={[styles.sectionTitle, { color: colors.textPrimary }, rtlText(isRTL)]}>
                {tx('Feedback requested from you', 'تقييمات مطلوبة منك')}
              </Text>
              {feedbackRequests.map((request) => {
                const draft = feedbackDrafts[request.id] ?? { rating: 0, comments: '' };
                return (
                  <View key={request.id} style={[styles.card, cardStyle]}>
                    <Text style={[styles.cardTitle, { color: colors.textPrimary }]}>
                      {request.subject?.fullName ?? tx('A colleague', 'زميل')}
                    </Text>
                    <Text style={[{ color: colors.textMuted, marginTop: 2 }, rtlText(isRTL)]}>
                      {request.cycle?.name ?? ''}
                    </Text>
                    {request.status === 'SUBMITTED' ? (
                      <Text style={[{ color: colors.successText, marginTop: 8 }, rtlText(isRTL)]}>
                        {tx(`Submitted — your rating: ${request.rating ?? '—'} / 5`, `تم الإرسال — تقييمك: ${request.rating ?? '—'} / 5`)}
                      </Text>
                    ) : (
                      <View style={styles.block}>
                        <RatingPicker
                          colors={colors}
                          value={draft.rating}
                          onChange={(rating) =>
                            setFeedbackDrafts((prev) => ({ ...prev, [request.id]: { ...draft, rating } }))
                          }
                        />
                        <TextInput
                          style={[styles.input, { borderColor: colors.border, color: colors.textPrimary, backgroundColor: colors.surfaceSubtle }]}
                          placeholder={tx('Your feedback (visible to their manager and HR only)', 'تقييمك (يظهر لمديره والموارد البشرية فقط)')}
                          placeholderTextColor={colors.textMuted}
                          value={draft.comments}
                          onChangeText={(comments) =>
                            setFeedbackDrafts((prev) => ({ ...prev, [request.id]: { ...draft, comments } }))
                          }
                          multiline
                        />
                        <TouchableOpacity
                          style={[styles.primaryButton, { backgroundColor: colors.primary }]}
                          onPress={() => void handleSubmitFeedback(request)}
                          disabled={busyKey === `feedback-${request.id}`}
                        >
                          <Text style={{ color: colors.textOnPrimary, fontWeight: '700' }}>
                            {tx('Submit feedback', 'إرسال التقييم')}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                );
              })}
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  circleBackButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: { flex: 1 },
  title: { fontSize: 20, fontWeight: '800' },
  subtitle: { fontSize: 12, marginTop: 2 },
  scrollContent: { padding: 16, paddingBottom: 40, gap: 10 },
  sectionTitle: { fontSize: 15, fontWeight: '800', marginTop: 14, marginBottom: 2 },
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 6,
  },
  cardTitle: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  statusPill: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  block: { marginTop: 10, gap: 10 },
  ratingRow: { flexDirection: 'row', gap: 8 },
  ratingChip: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    minHeight: 42,
  },
  flexInput: { flex: 1 },
  targetInput: { width: 110 },
  primaryButton: {
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  smallButton: {
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
});
