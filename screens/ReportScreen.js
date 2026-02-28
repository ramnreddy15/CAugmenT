import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  ScrollView,
  Image,
  ActivityIndicator,
  Dimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  FadeInDown,
} from 'react-native-reanimated';
import { StatusBar } from 'expo-status-bar';
import { apiService } from '../services/api';

const { width } = Dimensions.get('window');

export default function ReportScreen({ navigation, route }) {
  const { photos } = route.params || {};
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedTab, setSelectedTab] = useState('summary');

  useEffect(() => {
    generateReport();
  }, []);

  const generateReport = async () => {
    try {
      const generatedReport = await apiService.generateReport(photos, {
        equipmentModel: 'CAT 320 Excavator',
        operatorName: 'Field Inspector',
        location: 'Construction Site A',
      });
      setReport(generatedReport);
    } catch (error) {
      console.error('Error generating report:', error);
    } finally {
      setLoading(false);
    }
  };

  const getSeverityColor = (severity) => {
    switch (severity) {
      case 'high':
        return '#ff4444';
      case 'medium':
        return '#ffaa00';
      case 'low':
        return '#00d4ff';
      default:
        return '#888888';
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'needs_attention':
        return '#ffaa00';
      case 'critical':
        return '#ff4444';
      case 'good':
        return '#00ff88';
      default:
        return '#888888';
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar style="light" />
        <LinearGradient
          colors={['#1a1a2e', '#16213e']}
          style={styles.gradient}
        >
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#00d4ff" />
            <Text style={styles.loadingText}>Generating AI Report...</Text>
            <Text style={styles.loadingSubtext}>
              Analyzing {photos?.length || 0} photo{photos?.length !== 1 ? 's' : ''}
            </Text>
          </View>
        </LinearGradient>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <LinearGradient
        colors={['#1a1a2e', '#16213e']}
        style={styles.gradient}
      >
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}
          >
            <Text style={styles.backButtonText}>← Back</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Inspection Report</Text>
          <View style={styles.placeholder} />
        </View>

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Summary Card */}
          <Animated.View
            entering={FadeInDown.delay(100)}
            style={styles.summaryCard}
          >
            <LinearGradient
              colors={['rgba(0, 212, 255, 0.2)', 'rgba(0, 153, 204, 0.1)']}
              style={styles.summaryGradient}
            >
              <View style={styles.summaryHeader}>
                <Text style={styles.summaryTitle}>Inspection Summary</Text>
                <View
                  style={[
                    styles.statusBadge,
                    { backgroundColor: getStatusColor(report?.summary.overallStatus) },
                  ]}
                >
                  <Text style={styles.statusText}>
                    {report?.summary.overallStatus.replace('_', ' ').toUpperCase()}
                  </Text>
                </View>
              </View>

              <View style={styles.summaryStats}>
                <View style={styles.statItem}>
                  <Text style={styles.statValue}>{report?.summary.totalIssues || 0}</Text>
                  <Text style={styles.statLabel}>Total Issues</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.statItem}>
                  <Text style={styles.statValue}>{report?.summary.criticalIssues || 0}</Text>
                  <Text style={styles.statLabel}>Critical</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.statItem}>
                  <Text style={styles.statValue}>
                    {report?.aiInsights?.efficiencyScore || 0}%
                  </Text>
                  <Text style={styles.statLabel}>Efficiency</Text>
                </View>
              </View>

              <View style={styles.summaryInfo}>
                <Text style={styles.infoText}>
                  Equipment: {report?.summary.equipmentModel}
                </Text>
                <Text style={styles.infoText}>
                  Location: {report?.summary.location}
                </Text>
                <Text style={styles.infoText}>
                  Date: {new Date(report?.summary.inspectionDate).toLocaleDateString()}
                </Text>
              </View>
            </LinearGradient>
          </Animated.View>

          {/* Tabs */}
          <View style={styles.tabs}>
            <TouchableOpacity
              style={[styles.tab, selectedTab === 'summary' && styles.tabActive]}
              onPress={() => setSelectedTab('summary')}
            >
              <Text
                style={[
                  styles.tabText,
                  selectedTab === 'summary' && styles.tabTextActive,
                ]}
              >
                Issues
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tab, selectedTab === 'parts' && styles.tabActive]}
              onPress={() => setSelectedTab('parts')}
            >
              <Text
                style={[
                  styles.tabText,
                  selectedTab === 'parts' && styles.tabTextActive,
                ]}
              >
                Parts
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tab, selectedTab === 'insights' && styles.tabActive]}
              onPress={() => setSelectedTab('insights')}
            >
              <Text
                style={[
                  styles.tabText,
                  selectedTab === 'insights' && styles.tabTextActive,
                ]}
              >
                Insights
              </Text>
            </TouchableOpacity>
          </View>

          {/* Content based on selected tab */}
          {selectedTab === 'summary' && (
            <View style={styles.content}>
              {report?.issues.map((issue, index) => (
                <Animated.View
                  key={issue.id}
                  entering={FadeInDown.delay(200 + index * 100)}
                  style={styles.issueCard}
                >
                  <View style={styles.issueHeader}>
                    <View
                      style={[
                        styles.severityIndicator,
                        { backgroundColor: getSeverityColor(issue.severity) },
                      ]}
                    />
                    <View style={styles.issueHeaderText}>
                      <Text style={styles.issueTitle}>{issue.title}</Text>
                      <Text style={styles.issueLocation}>{issue.location}</Text>
                    </View>
                    <View
                      style={[
                        styles.severityBadge,
                        { backgroundColor: getSeverityColor(issue.severity) },
                      ]}
                    >
                      <Text style={styles.severityText}>
                        {issue.severity.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.issueDescription}>{issue.description}</Text>
                  <View style={styles.recommendationBox}>
                    <Text style={styles.recommendationLabel}>Recommendation:</Text>
                    <Text style={styles.recommendationText}>
                      {issue.recommendation}
                    </Text>
                  </View>
                  <View style={styles.confidenceBar}>
                    <Text style={styles.confidenceLabel}>
                      AI Confidence: {Math.round(issue.confidence * 100)}%
                    </Text>
                    <View style={styles.confidenceBarBg}>
                      <View
                        style={[
                          styles.confidenceBarFill,
                          {
                            width: `${issue.confidence * 100}%`,
                            backgroundColor: getSeverityColor(issue.severity),
                          },
                        ]}
                      />
                    </View>
                  </View>
                </Animated.View>
              ))}
            </View>
          )}

          {selectedTab === 'parts' && (
            <View style={styles.content}>
              {report?.parts.map((part, index) => (
                <Animated.View
                  key={part.id}
                  entering={FadeInDown.delay(200 + index * 100)}
                  style={styles.partCard}
                >
                  <View style={styles.partHeader}>
                    <Text style={styles.partNumber}>{part.partNumber}</Text>
                    <View
                      style={[
                        styles.fitmentBadge,
                        {
                          backgroundColor:
                            part.fitment > 0.9 ? '#00ff88' : '#ffaa00',
                        },
                      ]}
                    >
                      <Text style={styles.fitmentText}>
                        {Math.round(part.fitment * 100)}% Match
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.partName}>{part.name}</Text>
                  <Text style={styles.partDescription}>{part.description}</Text>
                  <View style={styles.partFooter}>
                    <Text style={styles.partPrice}>{part.price}</Text>
                    <Text
                      style={[
                        styles.partAvailability,
                        {
                          color: part.availability === 'In Stock' ? '#00ff88' : '#ffaa00',
                        },
                      ]}
                    >
                      {part.availability}
                    </Text>
                  </View>
                </Animated.View>
              ))}
            </View>
          )}

          {selectedTab === 'insights' && (
            <View style={styles.content}>
              <Animated.View
                entering={FadeInDown.delay(200)}
                style={styles.insightCard}
              >
                <Text style={styles.insightTitle}>AI Insights</Text>
                <View style={styles.scoreContainer}>
                  <View style={styles.scoreItem}>
                    <Text style={styles.scoreValue}>
                      {report?.aiInsights?.efficiencyScore || 0}%
                    </Text>
                    <Text style={styles.scoreLabel}>Efficiency Score</Text>
                  </View>
                  <View style={styles.scoreItem}>
                    <Text style={styles.scoreValue}>
                      {report?.aiInsights?.safetyScore || 0}%
                    </Text>
                    <Text style={styles.scoreLabel}>Safety Score</Text>
                  </View>
                </View>
                <View style={styles.recommendationsList}>
                  <Text style={styles.recommendationsTitle}>Recommendations:</Text>
                  {report?.aiInsights?.recommendations.map((rec, index) => (
                    <View key={index} style={styles.recommendationItem}>
                      <Text style={styles.recommendationBullet}>•</Text>
                      <Text style={styles.recommendationItemText}>{rec}</Text>
                    </View>
                  ))}
                </View>
              </Animated.View>
            </View>
          )}

          {/* Photos Section */}
          <View style={styles.photosSection}>
            <Text style={styles.sectionTitle}>Captured Photos</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {photos?.map((photo, index) => (
                <View key={index} style={styles.photoCard}>
                  <Image source={{ uri: photo.uri }} style={styles.photoImage} />
                  <Text style={styles.photoAnalysis}>
                    {report?.photos[index]?.analysis || 'Analysis pending...'}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        </ScrollView>
      </LinearGradient>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  gradient: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    paddingTop: 10,
  },
  backButton: {
    padding: 8,
  },
  backButtonText: {
    fontSize: 18,
    fontFamily: 'Inter-SemiBold',
    color: '#ffffff',
  },
  headerTitle: {
    fontSize: 20,
    fontFamily: 'Inter-Bold',
    color: '#ffffff',
  },
  placeholder: {
    width: 60,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    fontSize: 20,
    fontFamily: 'Inter-Bold',
    color: '#ffffff',
    marginTop: 20,
  },
  loadingSubtext: {
    fontSize: 14,
    fontFamily: 'Inter-Regular',
    color: '#b0b0b0',
    marginTop: 8,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  summaryCard: {
    borderRadius: 20,
    overflow: 'hidden',
    marginBottom: 20,
  },
  summaryGradient: {
    padding: 20,
  },
  summaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  summaryTitle: {
    fontSize: 24,
    fontFamily: 'Inter-Bold',
    color: '#ffffff',
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 12,
    fontFamily: 'Inter-Bold',
    color: '#ffffff',
  },
  summaryStats: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 20,
  },
  statItem: {
    alignItems: 'center',
  },
  statValue: {
    fontSize: 32,
    fontFamily: 'Inter-Bold',
    color: '#00d4ff',
    marginBottom: 4,
  },
  statLabel: {
    fontSize: 12,
    fontFamily: 'Inter-Regular',
    color: '#b0b0b0',
  },
  statDivider: {
    width: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  summaryInfo: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
    paddingTop: 16,
  },
  infoText: {
    fontSize: 14,
    fontFamily: 'Inter-Regular',
    color: '#b0b0b0',
    marginBottom: 4,
  },
  tabs: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 12,
    padding: 4,
    marginBottom: 20,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 8,
  },
  tabActive: {
    backgroundColor: '#00d4ff',
  },
  tabText: {
    fontSize: 14,
    fontFamily: 'Inter-SemiBold',
    color: '#b0b0b0',
  },
  tabTextActive: {
    color: '#ffffff',
  },
  content: {
    marginBottom: 20,
  },
  issueCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  issueHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  severityIndicator: {
    width: 4,
    height: 40,
    borderRadius: 2,
    marginRight: 12,
  },
  issueHeaderText: {
    flex: 1,
  },
  issueTitle: {
    fontSize: 18,
    fontFamily: 'Inter-Bold',
    color: '#ffffff',
    marginBottom: 4,
  },
  issueLocation: {
    fontSize: 12,
    fontFamily: 'Inter-Regular',
    color: '#b0b0b0',
  },
  severityBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  severityText: {
    fontSize: 10,
    fontFamily: 'Inter-Bold',
    color: '#ffffff',
  },
  issueDescription: {
    fontSize: 14,
    fontFamily: 'Inter-Regular',
    color: '#e0e0e0',
    marginBottom: 12,
    lineHeight: 20,
  },
  recommendationBox: {
    backgroundColor: 'rgba(0, 212, 255, 0.1)',
    borderRadius: 8,
    padding: 12,
    marginBottom: 12,
  },
  recommendationLabel: {
    fontSize: 12,
    fontFamily: 'Inter-SemiBold',
    color: '#00d4ff',
    marginBottom: 4,
  },
  recommendationText: {
    fontSize: 14,
    fontFamily: 'Inter-Regular',
    color: '#ffffff',
    lineHeight: 20,
  },
  confidenceBar: {
    marginTop: 8,
  },
  confidenceLabel: {
    fontSize: 12,
    fontFamily: 'Inter-Regular',
    color: '#b0b0b0',
    marginBottom: 4,
  },
  confidenceBarBg: {
    height: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 3,
    overflow: 'hidden',
  },
  confidenceBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  partCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  partHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  partNumber: {
    fontSize: 14,
    fontFamily: 'Inter-Bold',
    color: '#00d4ff',
  },
  fitmentBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  fitmentText: {
    fontSize: 12,
    fontFamily: 'Inter-Bold',
    color: '#ffffff',
  },
  partName: {
    fontSize: 18,
    fontFamily: 'Inter-Bold',
    color: '#ffffff',
    marginBottom: 8,
  },
  partDescription: {
    fontSize: 14,
    fontFamily: 'Inter-Regular',
    color: '#b0b0b0',
    marginBottom: 12,
  },
  partFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  partPrice: {
    fontSize: 18,
    fontFamily: 'Inter-Bold',
    color: '#00d4ff',
  },
  partAvailability: {
    fontSize: 12,
    fontFamily: 'Inter-SemiBold',
  },
  insightCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  insightTitle: {
    fontSize: 24,
    fontFamily: 'Inter-Bold',
    color: '#ffffff',
    marginBottom: 20,
  },
  scoreContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 24,
  },
  scoreItem: {
    alignItems: 'center',
  },
  scoreValue: {
    fontSize: 48,
    fontFamily: 'Inter-Bold',
    color: '#00d4ff',
    marginBottom: 8,
  },
  scoreLabel: {
    fontSize: 14,
    fontFamily: 'Inter-Regular',
    color: '#b0b0b0',
  },
  recommendationsList: {
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
    paddingTop: 16,
  },
  recommendationsTitle: {
    fontSize: 18,
    fontFamily: 'Inter-Bold',
    color: '#ffffff',
    marginBottom: 12,
  },
  recommendationItem: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  recommendationBullet: {
    fontSize: 18,
    fontFamily: 'Inter-Bold',
    color: '#00d4ff',
    marginRight: 12,
  },
  recommendationItemText: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Inter-Regular',
    color: '#e0e0e0',
    lineHeight: 20,
  },
  photosSection: {
    marginTop: 20,
  },
  sectionTitle: {
    fontSize: 20,
    fontFamily: 'Inter-Bold',
    color: '#ffffff',
    marginBottom: 16,
  },
  photoCard: {
    width: width * 0.7,
    marginRight: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 12,
    overflow: 'hidden',
  },
  photoImage: {
    width: '100%',
    height: 200,
    resizeMode: 'cover',
  },
  photoAnalysis: {
    padding: 12,
    fontSize: 12,
    fontFamily: 'Inter-Regular',
    color: '#b0b0b0',
  },
});
