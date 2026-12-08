namespace DispatchDash.Api.Models;

public record TrafficSegment(string FromId, string ToId, double Multiplier);

/// <summary>
/// The clock of a round. Every truck leaves the depot at <see cref="DayStartMinutes"/>; a stop takes
/// <see cref="ServiceMinutes"/>. A morning customer must be reached by <see cref="MorningEndMinutes"/>;
/// an afternoon customer is not served before <see cref="AfternoonStartMinutes"/> (the truck waits) and must be
/// reached by <see cref="AfternoonEndMinutes"/>. Each minute late costs <see cref="LatePenaltyPerMinute"/>.
/// Times are minutes after midnight.
/// </summary>
public record Schedule(
    int DayStartMinutes = 8 * 60,
    int ServiceMinutes = 10,
    int MorningEndMinutes = 9 * 60 + 30,
    int AfternoonStartMinutes = 11 * 60,
    int AfternoonEndMinutes = 16 * 60,
    int LatePenaltyPerMinute = 10);

/// <summary>Road distances (km) and driving times (minutes) between the depot and the round's customers.</summary>
public record TravelMatrix(List<string> Ids, double[][] Km, double[][] Minutes);

public record RoundConfig(
    int RoundNumber,
    string Title,
    string Description,
    List<Customer> Customers,
    List<Vehicle> Vehicles,
    Depot Depot,
    int TimerSeconds,
    int IntroSeconds,
    List<TrafficSegment> TrafficSegments,
    Schedule? Schedule = null,
    TravelMatrix? Travel = null);
